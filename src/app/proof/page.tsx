import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import { Check, CircleAlert, FileText, ImagePlus, Loader2, Lock, MessageCircle, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import BigPicture from '@/components/BigPicture';
import { LockedPdfBox, PdfOpenedLine, useInfoNeeded } from '@/components/InfoNeeded';
import { OriginalsOnly } from '@/components/OriginalsOnly';
import { PaperQuestionBox } from '@/components/PaperQuestionBox';
import AppGuide from '@/components/papersGuide/AppGuide';
import DoorFault, { useMyPapers } from '@/components/papersGuide/DoorFault';
import FaultCard from '@/components/papersGuide/FaultCard';
import GuideSheet from '@/components/papersGuide/GuideSheet';
import GuideStrip from '@/components/papersGuide/GuideStrip';
import { TwoMonthsBody } from '@/components/papersGuide/TwoMonths';
import { SendInBrowser } from '@/components/SendInBrowser';
import { SignPromise } from '@/components/SignPromise';
import SlideAcross from '@/components/slide/SlideAcross';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import KeepFilm from '@/components/waiting/KeepFilm';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { getDateFormatterLocale } from '@/utils/dateFormatters';

import HippoStory from '@/app/screen/HippoStory';
import { usePickerWatch } from '@/app/screen/PickerHelp';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { askedCode, trackProofLink } from '@/lib/analytics/proofLink';
import { type DoorCard, rowCard, rowOfItem } from '@/lib/doorFault';
import { hasStoredSession } from '@/lib/inAppHandoff';
import { fetchLockedLink, type InfoNeeded, type LockedLink } from '@/lib/infoNeeded';
import { otherLanguage } from '@/lib/otherLanguages';
import { type FaultCardWords, WEB_PAY_ROW, webPayCard, webPayDays } from '@/lib/paperFaults';
import { addMoreProof, answerLinkQuestion, fetchLinkQuestions, LINK_MAX_FILES } from '@/lib/paperQuestions';
import { firstShots, guideForAsk, type GuideKey, guideWords, sheetFor } from '@/lib/papersGuide';
import { APP_GUIDE_COPY, gcashPdfGuide } from '@/lib/papersHowTo';
import { type MyPapers, type PaperAsk, PAPERS_COPY, paperText } from '@/lib/papersStep';
import {
   asksWhoseName,
   BILL_MINE,
   BILL_OTHER,
   changedItems,
   linkChange,
   type LinkChange,
   missingItems,
   nameOnBill,
   type ProofAnswers,
   type ProofItem,
   signProblem
} from '@/lib/proofRequests';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { forgetKept, keptUpload, stillUsable } from '@/lib/upload/keptUpload';
import { WAIT_COPY } from '@/lib/waiting/copy';
import { waitEnded } from '@/lib/waiting/waitGame';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

import { isAgentLink, listOf, pesos, type PickedPayment } from '../../../supabase/functions/_shared/agentProof';
import { isApplicantAsk } from '../../../supabase/functions/_shared/applicantAskWords';
import { isCallFollowup } from '../../../supabase/functions/_shared/callLink';

// moodeng.app/proof/<token> — the link the team sends a new applicant after their call, to back up
// what they said (proof they work at their company, their work visa, a couple of written answers).
// No sign-in: the token is the key. One card per thing asked; a proof takes photos/PDFs, or "I don't
// have this" + why; a question takes a written answer. Send stays off until every card is done. When the
// team asks again, what they sent before doesn't count: one new file or answer is needed before Send.
// Files go to the private proof-requests bucket under {token}/...; submit_proof_request() saves it and
// pings the team. No automatic checks — the team reads it in Admin → People → Proof requests.
// A link made by the papers rule (a loan request waits for papers, migration 20261215220000) says "One more thing",
// that the request waits and is not rejected, and ticks the papers we already have (on_file).

// Two months of GCash is more than 6 screenshots (the server takes 30 for the whole link).
const MAX_FILES_PER_ITEM = 10;
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';
const ACCEPTED = new Set(ACCEPT.split(','));

/** How one paper of a sent link looks to us (get_proof_request `rows`). told = they said they can't get it. */
type RowLook = 'ok' | 'more' | 'reading' | 'told';
type Stage = 'loading' | 'not_found' | 'expired' | 'open' | 'sending' | 'submitted' | 'done';
type Request = {
   first_name: string | null;
   message: string | null;
   items: ProofItem[];
   stage: 'open' | 'expired' | 'submitted' | 'done';
   ask_again: string | null;
   answers: ProofAnswers;
   file_counts: Record<string, number>;
   /** Null = nothing was ever sent through it (a link can be closed without a send). */
   submitted_at?: string | null;
   /** Only on a link made by the papers rule. */
   papers_rule?: boolean;
   on_file?: string[];
   /** A loan request waits for this link (the betting rule's). */
   request_waits?: boolean;
   /** The words they sign, when the link asks for a promise. */
   promise?: { en: string; fil: string; terms?: string };
   /** Only on a sent link, by item id. No word for a row = a green tick, as before. Never says that we found a problem. */
   rows?: Partial<Record<string, RowLook>>;
};
type Picked = { key: string; item: string; file: File; preview: string | null; error: string | null };

export type ProofPagePreview = {
   stage: Stage;
   request?: Request;
   picked?: Array<{ item: string; name: string }>;
   info?: InfoNeeded;
   pdfLocked?: boolean;
   lockedLink?: LockedLink;
   /** Our AI's questions about what they sent. */
   ask?: PaperAsk;
   /** Their own list: signed in on the phone that opened the link. */
   papers?: MyPapers;
   reading?: boolean;
   canAdd?: boolean;
};

const facebookHref = () =>
   typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
      ? EXTERNAL_LINKS.support.messengerLoginCodeAndroid
      : EXTERNAL_LINKS.support.messengerDocuments;

const draftKey = (token: string) => `proof-draft:${token}`;
const readDraft = (token: string): ProofAnswers | null => {
   try {
      const raw = window.localStorage.getItem(draftKey(token));
      return raw ? (JSON.parse(raw) as ProofAnswers) : null;
   } catch {
      return null;
   }
};
const writeDraft = (token: string, answers: ProofAnswers | null) => {
   try {
      if (answers) window.localStorage.setItem(draftKey(token), JSON.stringify(answers));
      else window.localStorage.removeItem(draftKey(token));
   } catch {
      // Private window / blocked storage: the draft just isn't kept.
   }
};

// Lines with a name in them (theirs, a file's): the page translation can't match those, so each language is here.
const HI: Record<LocaleCode, (name: string | null) => string> = {
   en: (name) => `Hi${name ? ` ${name}` : ''}!`,
   fil: (name) => `Hi${name ? ` ${name}` : ''}!`,
   id: (name) => `Hai${name ? ` ${name}` : ''}!`,
   th: (name) => `สวัสดี${name ? ` ${name}` : ''}!`,
   vi: (name) => `Chào${name ? ` ${name}` : ' bạn'}!`
};
const ONE_LAST_STEP: Record<LocaleCode, string> = {
   en: 'One last step',
   fil: 'Isang huling hakbang',
   id: 'Satu langkah terakhir',
   th: 'อีกขั้นตอนสุดท้าย',
   vi: 'Bước cuối cùng'
};
/** "Is your name on it?": the page-wide "Yes" and "No" are "have" and "don't have" in Thai, which don't answer this. */
const YES_NO: Record<LocaleCode, { yes: string; no: string }> = {
   en: { yes: 'Yes', no: 'No' },
   fil: { yes: 'Oo', no: 'Hindi' },
   id: { yes: 'Ya', no: 'Tidak' },
   th: { yes: 'ใช่', no: 'ไม่ใช่' },
   vi: { yes: 'Có', no: 'Không' }
};
const REMOVE: Record<LocaleCode, string> = { en: 'Remove', fil: 'Tanggalin ang', id: 'Hapus', th: 'ลบ', vi: 'Gỡ' };

const fieldClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';

/** Under a bill: is it their own name on it, and if not, whose? A bill in a parent's or landlord's name is fine. */
function WhoseName({ text, onChange }: { text: string | undefined; onChange: (text: string) => void }) {
   const inputId = useId();
   const { whose, who } = nameOnBill(text);
   const { yes, no } = YES_NO[useOptionalLocalization()?.locale ?? 'en'];
   const choice = (picked: boolean) =>
      `min-h-[48px] flex-1 rounded-[14px] border-2 px-3 text-[16px] font-bold ${
         picked
            ? 'border-[#6b55f7] bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140] dark:text-[#b4a6ff]'
            : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-transparent dark:text-[#d9cfe8]'
      }`;
   return (
      <div className="flex flex-col gap-2.5">
         <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Is your name on it?</p>
         <div className="flex gap-2">
            <button aria-pressed={whose === 'mine'} className={choice(whose === 'mine')} onClick={() => onChange(BILL_MINE)} type="button">
               {yes}
            </button>
            <button
               aria-pressed={whose === 'other'}
               className={choice(whose === 'other')}
               onClick={() => onChange(`${BILL_OTHER}${who}`)}
               type="button"
            >
               {no}
            </button>
         </div>
         {whose === 'other' ? (
            <>
               <label className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor={inputId}>
                  Whose name, and how are you related?
               </label>
               <input
                  className={fieldClass}
                  id={inputId}
                  maxLength={200}
                  onChange={(e) => onChange(`${BILL_OTHER}${e.target.value}`)}
                  placeholder="Maria Cruz, my mother"
                  value={who}
               />
               <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">That’s okay. Family or landlord is fine.</p>
            </>
         ) : null}
      </div>
   );
}

/** The payments of their own history that an ask is about, as their GCash shows them: amount, who, day and time. */
function PickedPayments({ list, locale }: { list: PickedPayment[]; locale: LocaleCode }) {
   const when = (p: PickedPayment) =>
      new Date(`${p.day}T${p.at ?? '00:00'}:00Z`).toLocaleString(getDateFormatterLocale(locale), {
         month: 'short',
         day: 'numeric',
         ...(p.at ? { hour: 'numeric', minute: '2-digit', hour12: true } : {}),
         timeZone: 'UTC'
      });
   return (
      <ul className="flex flex-col gap-1.5" data-i18n-skip="" data-testid="picked-payments">
         {list.map((p, i) => (
            <li
               className="flex items-baseline justify-between gap-3 rounded-[12px] bg-[#f8f1ff] px-3.5 py-2.5 text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]"
               key={`${i}-${p.day}-${p.at}-${p.php}`}
            >
               <span className="min-w-0">
                  <span className="block text-[16px] font-bold tabular-nums">{pesos(p.php)}</span>
                  <span className="block truncate text-[14px] text-[#7b6b8c] dark:text-[#b9abcc]">{p.who}</span>
               </span>
               <span className="shrink-0 text-right text-[14px] font-semibold tabular-nums">{when(p)}</span>
            </li>
         ))}
      </ul>
   );
}

const DISC = 'grid size-6 shrink-0 place-items-center rounded-full';
/** A tick only for what is enough: what still needs something, is being read, or a person looks at has its own mark. */
const ROW_MARK: Record<RowLook, ReactNode> = {
   ok: (
      <span className={`${DISC} bg-[#4aa256] text-white`}>
         <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
      </span>
   ),
   more: (
      <CircleAlert
         aria-hidden="true"
         className="size-6 shrink-0 fill-[#fff1d6] text-[#b4540a] dark:fill-[#33270f] dark:text-[#ffb067]"
         strokeWidth={2.2}
      />
   ),
   reading: (
      <span className={`${DISC} bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140] dark:text-[#b4a6ff]`}>
         <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" strokeWidth={2.6} />
      </span>
   ),
   told: (
      <span className={`${DISC} bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140] dark:text-[#b4a6ff]`}>
         <MessageCircle aria-hidden="true" className="size-3.5" strokeWidth={2.4} />
      </span>
   )
};
/** Its mark, the paper's name and a small line under it. */
function PaperRow({ label, line, lineClass, look = 'ok' }: { label: string; line: string; lineClass: string; look?: RowLook }) {
   return (
      <li className="flex items-center gap-2.5 text-[15px] font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]" data-look={look}>
         {ROW_MARK[look]}
         <span className="flex min-w-0 flex-col">
            {label}
            <span className={`text-[13px] font-normal ${lineClass}`}>{line}</span>
         </span>
      </li>
   );
}

/** "Add photo or PDF": the same on every card. */
const addClass =
   'flex min-h-[52px] items-center justify-center gap-2 rounded-[16px] border-2 border-dashed border-[#7661f9] bg-white px-4 text-[16px] font-bold text-[#6b55f7] active:scale-[0.99] disabled:opacity-60 dark:bg-transparent';
/** The reads come one by one: look this often, and not longer than this. */
const ROWS_EVERY_MS = 8000;
const ROWS_FOR_MS = 5 * 60 * 1000;
/** The sent page waits this long at most for what the server says about it (is it being read, is there a question), so it is drawn once and holds still. */
const SETTLE_MS = 4000;
const settled = (work: Promise<unknown>) =>
   Promise.race([work.catch(() => undefined), new Promise<void>((done) => window.setTimeout(done, SETTLE_MS))]);

export default function ProofRequestPage({ preview }: { preview?: ProofPagePreview } = {}) {
   const { token = '' } = useParams();
   const navigate = useNavigate();
   // The papers' names, the password box and the promise have our own Filipino; the site translates the rest.
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const ownLang = locale === 'fil' ? 'fil' : 'en';
   const [stage, setStage] = useState<Stage>(preview?.stage ?? 'loading');
   const [request, setRequest] = useState<Request | null>(preview?.request ?? null);
   const [answers, setAnswers] = useState<ProofAnswers>(preview?.request?.answers ?? {});
   const [picked, setPicked] = useState<Picked[]>(
      (preview?.picked ?? []).map((p, i) => ({
         key: `preview-${i}`,
         item: p.item,
         file: new File([''], p.name, { type: p.name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' }),
         preview: null,
         error: null
      }))
   );
   const [sentCount, setSentCount] = useState(0);
   const [error, setError] = useState<string | null>(null);
   const [changed, setChanged] = useState<LinkChange | null>(null);
   const [showMissing, setShowMissing] = useState(false);
   const inputs = useRef<Record<string, HTMLInputElement | null>>({});
   usePreloadFilms(READING_FILMS, stage === 'open');
   // Signed in on their own link: the password of a locked PDF is asked here too, and a request that waits is said.
   const { info, user, refresh, pdfOpened, onOpened } = useInfoNeeded(
      !preview,
      preview ? (preview.info ?? { amount: null, token: null, items: [], locked: null }) : undefined
   );
   const isOwnLink = Boolean(preview) || info?.token === token;
   const [guideItem, setGuideItem] = useState<string | null>(null);
   // Remembered per person: the token is no longer listed once it's sent, and someone else may sign in meanwhile.
   const [ownedBy, setOwnedBy] = useState<string | null>(null);
   useEffect(() => {
      if (isOwnLink) setOwnedBy(user);
   }, [isOwnLink, user]);
   const ownLink = isOwnLink || (user !== null && ownedBy === user);
   // Signed in as the one the link is for: their list says what was wrong with what they sent (@/lib/doorFault). Else the plain rows.
   const [papersTurn, setPapersTurn] = useState(0);
   const myPapers = useMyPapers(ownLink && (!preview || Boolean(preview.papers)), info?.amount ?? null, preview?.papers, papersTurn);
   const waits = ownLink && info?.amount != null;
   const lockedBox =
      ownLink && info?.locked ? (
         <section className="rounded-[20px] bg-white p-3 dark:bg-dv2-card">
            <LockedPdfBox key={info.locked.doc} language={ownLang} locked={info.locked} onDone={() => void refresh()} onOpened={onOpened} />
         </section>
      ) : null;
   // Not signed in here (the email's link), or back after sending: say the PDF is locked and where to type its password.
   const [pdfLocked, setPdfLocked] = useState(Boolean(preview?.pdfLocked));
   useEffect(() => {
      if (preview) return;
      let cancelled = false;
      const load = () =>
         void getSupabaseBrowserClient()
            .rpc('proof_link_pdf_locked' as never, { p_token: token } as never)
            .then((reply: { data: unknown; error: unknown }) => {
               if (!cancelled && !reply.error) setPdfLocked(reply.data === true);
            });
      load();
      // Back from typing it on /documents in another tab: stop asking.
      const onShow = () => {
         if (document.visibilityState === 'visible') load();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         cancelled = true;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [preview, token]);
   // A PDF sent through this very link that nothing opens: its password box, no sign-in needed. The server finds out
   // a few seconds after the send, so keep looking while it says so, and again when they come back.
   const [lockedLink, setLockedLink] = useState<LockedLink | null>(preview?.lockedLink ?? null);
   const [linkOpened, setLinkOpened] = useState(false);
   const [checking, setChecking] = useState(false);
   const linkTurn = useRef(0);
   // Facebook's own browser often won't open the photos: the way out is this same link in Chrome / Safari, never the
   // Messenger chat (George, 2026-12-16). `pickFor` = the card whose button was tapped.
   const picker = usePickerWatch();
   const [pickFor, setPickFor] = useState<string | null>(null);
   // The papers guide's example sheet for one ask (the same pictures as the loan form), or null.
   const [guideSheet, setGuideSheet] = useState<{ item: string; guide: Exclude<GuideKey, 'lands'>; twoMonths?: true } | null>(null);
   /** The GCash guide is open in place of the PDF row's card. */
   const [howOpen, setHowOpen] = useState(false);
   /** They picked more than fits one ask: said, never dropped quietly. */
   const [overFull, setOverFull] = useState<string | null>(null);
   const camera = useRef<HTMLInputElement | null>(null);
   const loadLockedLink = useCallback(async () => {
      if (preview) return;
      const mine = ++linkTurn.current;
      const found = await fetchLockedLink(token);
      if (mine !== linkTurn.current || found === undefined) return;
      setLockedLink(found.locked);
      setChecking(found.checking);
      if (found.locked) setLinkOpened(false);
   }, [preview, token]);
   useEffect(() => {
      void loadLockedLink();
      const onShow = () => {
         if (document.visibilityState === 'visible') void loadLockedLink();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         linkTurn.current++;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [loadLockedLink]);
   // The server says when it has looked at the files (2 minutes at most), so a reload keeps looking too.
   useEffect(() => {
      if (!checking || preview) return;
      const timer = window.setInterval(() => void loadLockedLink(), 4000);
      return () => window.clearInterval(timer);
   }, [checking, preview, loadLockedLink]);
   // After a send our AI reads it and may have a question or two (George, 2026-12-17): asked right here. The read takes a
   // few minutes, so keep looking while the server says it is at it, and again when they come back.
   const [ask, setAsk] = useState<PaperAsk | null>(preview?.ask ?? null);
   const [reading, setReading] = useState(Boolean(preview?.reading));
   const [answered, setAnswered] = useState(false);
   // "Submit it to the same link" (2026-12-26): a link that was sent still takes one more paper.
   const [canAdd, setCanAdd] = useState(Boolean(preview?.canAdd));
   /** The server has said (or could not say) whether this link still takes files. */
   const [looked, setLooked] = useState(Boolean(preview));
   const [moreState, setMoreState] = useState<'idle' | 'busy' | 'failed'>('idle');
   const moreBusy = useRef(false);
   // Closed until they tap it: open by itself it reads as "we ask you again" (2026-12-29).
   const [moreOpen, setMoreOpen] = useState(false);
   const [added, setAdded] = useState(false);
   const askTurn = useRef(0);
   const addMore = useRef<HTMLInputElement | null>(null);
   const [addState, setAddState] = useState<'idle' | 'busy' | 'failed'>('idle');
   /** They picked more than one go takes: said, never dropped without a word. */
   const [leftOut, setLeftOut] = useState(false);
   const isSent = stage === 'submitted';
   const loadAsk = useCallback(async () => {
      if (preview) return;
      const mine = ++askTurn.current;
      const found = await fetchLinkQuestions(token);
      if (mine !== askTurn.current) return;
      setLooked(true);
      if (found === undefined) return;
      setAsk(found.ask);
      setReading(found.reading);
      setCanAdd(found.canAdd);
   }, [preview, token]);
   useEffect(() => {
      if (preview || !isSent) return;
      void loadAsk();
      const onShow = () => {
         if (document.visibilityState === 'visible') void loadAsk();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         askTurn.current++;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [preview, isSent, linkOpened, loadAsk]);
   useEffect(() => {
      if (preview || !isSent || !reading) return;
      const timer = window.setInterval(() => void loadAsk(), 8000);
      return () => window.clearInterval(timer);
   }, [preview, isSent, reading, loadAsk]);
   const wasReading = useRef(reading);
   useEffect(() => {
      if (wasReading.current && !reading) waitEnded(!ask);
      wasReading.current = reading;
   }, [ask, reading]);
   // What we have from them now, for "What we got from you": after a send, one more paper, or an answer with files.
   const sentTurn = useRef(0);
   const reloadSent = useCallback(async () => {
      if (preview) return;
      const mine = ++sentTurn.current;
      const { data } = await getSupabaseBrowserClient().rpc('get_proof_request', { p_token: token });
      const row = data as Request | null;
      if (mine !== sentTurn.current || (row?.stage !== 'submitted' && row?.stage !== 'done')) return;
      setRequest(row);
      setStage(row.stage);
   }, [preview, token]);
   // Ticks only for what is enough: the server's word for each paper. While one is being read, look again until it is.
   const looksKey = isSent && request?.rows ? JSON.stringify(request.rows) : '';
   const rowReading = isSent && Object.values(request?.rows ?? {}).includes('reading');
   useEffect(() => {
      if (preview || !rowReading) return;
      const from = Date.now();
      const load = () => void reloadSent().catch(() => undefined);
      const timer = window.setInterval(() => {
         if (Date.now() - from > ROWS_FOR_MS) window.clearInterval(timer);
         else load();
      }, ROWS_EVERY_MS);
      const onShow = () => {
         if (document.visibilityState === 'visible') load();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [preview, rowReading, reloadSent]);
   const seenLooks = useRef('');
   useEffect(() => {
      if (preview || !looksKey || seenLooks.current === looksKey) return;
      seenLooks.current = looksKey;
      const all = Object.values(JSON.parse(looksKey) as Record<string, RowLook>);
      const n = (look: RowLook) => all.filter((l) => l === look).length;
      trackProofLink('proof_rows_seen', { ok: n('ok'), more: n('more'), reading: n('reading'), told: n('told') });
      // Read now: their own list knows the exact days.
      if (n('more')) setPapersTurn((turn) => turn + 1);
   }, [preview, looksKey]);
   const onAnswer = async (questionId: string, answer: string | File[]) => {
      const ok = preview ? true : await answerLinkQuestion(token, questionId, answer);
      if (!ok) return false;
      askTurn.current++;
      setAsk((prev) => {
         const open = (prev?.open ?? []).filter((q) => q.id !== questionId);
         return prev && open.length ? { ...prev, open } : null;
      });
      setAnswered(true);
      setAddState('idle');
      if (typeof answer !== 'string' || request?.rows) void reloadSent().catch(() => undefined);
      return true;
   };
   const addAnswerFiles = async (list: FileList | null) => {
      const files = Array.from(list ?? []).slice(0, LINK_MAX_FILES);
      setLeftOut((list?.length ?? 0) > LINK_MAX_FILES);
      const question = ask?.open[0];
      if (!files.length || !question) return;
      setAddState('busy');
      if (!(await onAnswer(question.id, files))) setAddState('failed');
   };
   const sendMore = async (item: string, list: FileList | null) => {
      // More than one go takes was refused as a whole, as if the internet were gone.
      const files = Array.from(list ?? []).slice(0, LINK_MAX_FILES);
      setLeftOut((list?.length ?? 0) > LINK_MAX_FILES);
      if (!files.length || moreBusy.current) return;
      moreBusy.current = true;
      picker.setBlocked(false);
      setMoreState('busy');
      const ok = preview ? true : await addMoreProof(token, item, files);
      moreBusy.current = false;
      setMoreState(ok ? 'idle' : 'failed');
      if (!ok) return;
      setMoreOpen(false);
      setAdded(true);
      // It is being read from now on; the server's own word replaces it.
      setRequest((prev) => (prev?.rows ? { ...prev, rows: { ...prev.rows, [item]: 'reading' } } : prev));
      void reloadSent().catch(() => undefined);
      setAnswered(false);
      setLinkOpened(false);
      setChecking(files.some((f) => f.type === 'application/pdf'));
      void loadLockedLink();
      void loadAsk();
   };
   const askBox =
      isSent && ask ? (
         <section className="flex flex-col gap-3 rounded-[20px] bg-white p-5 dark:bg-dv2-card" data-testid="proof-questions">
            <p className="text-[19px] font-bold leading-[24px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {ask.total > 1 ? 'A few questions about what you sent' : 'One question about what you sent'}
            </p>
            <PaperQuestionBox
               addFiles={{
                  onClick: () => addMore.current?.click(),
                  label: addState === 'busy' ? 'Sending…' : PAPERS_COPY[ownLang].addFiles
               }}
               ask={ask}
               copy={PAPERS_COPY[ownLang]}
               language={ownLang}
               onAnswer={(id, answer) => onAnswer(id, typeof answer === 'string' ? answer : [answer])}
               place="proof_question"
            />
            <input
               accept={ACCEPT}
               data-testid="proof-question-files"
               hidden
               multiple
               onChange={(e) => {
                  const list = e.target.files;
                  if (addState !== 'busy') void addAnswerFiles(list);
                  e.target.value = '';
               }}
               ref={addMore}
               type="file"
            />
            {addState === 'failed' ? (
               <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
                  That didn’t send. Use photos or a PDF, up to 10 MB each, and try again.
               </p>
            ) : null}
         </section>
      ) : null;
   const linkAsk = lockedLink ? (
      <section className="rounded-[20px] bg-white p-3 dark:bg-dv2-card">
         <LockedPdfBox
            key={lockedLink.files.join()}
            language={ownLang}
            locked={lockedLink}
            onDone={() => void loadLockedLink()}
            onShots={() => {
               setLockedLink(null);
               setStage('submitted');
               void loadLockedLink();
            }}
            onOpened={() => {
               setLockedLink(null);
               setLinkOpened(true);
               // Another locked file of this send has its own password: it is asked for now.
               void loadLockedLink();
            }}
         />
      </section>
   ) : null;
   const openedLine = pdfOpened || linkOpened ? <PdfOpenedLine language={ownLang} /> : null;
   const lockedAsk =
      lockedBox ??
      (pdfLocked && (preview || !ownLink) ? (
         <section className="flex flex-col gap-3 rounded-[20px] bg-white p-5 dark:bg-dv2-card" data-testid="locked-pdf-link">
            <div>
               <p className="text-[17px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">🔒 Your PDF is locked</p>
               <p className="mt-1 text-[15px] leading-[20px] text-[#6b5c7c] dark:text-[#b9abcc]">
                  Help us open it, or send screenshots instead.
               </p>
            </div>
            <a
               className="flex min-h-[46px] items-center justify-center rounded-[14px] bg-[#6b55f7] px-4 text-[16px] font-bold text-white"
               href="/documents"
               rel="noreferrer"
               target="_blank"
            >
               Open my PDF
            </a>
         </section>
      ) : null);

   useEffect(() => {
      if (preview) return;
      let cancelled = false;
      void getSupabaseBrowserClient()
         .rpc('get_proof_request', { p_token: token })
         .then(({ data, error: rpcError }) => {
            if (cancelled) return;
            const row = data as Request | null;
            if (rpcError || !row) {
               trackProofLink('proof_link_shown', { stage: rpcError ? 'failed' : 'not_found' });
               return setStage('not_found');
            }
            trackProofLink('proof_link_shown', {
               stage: row.stage,
               items: (row.items ?? []).map((i) => askedCode(i.id)),
               asked_again: Boolean(row.ask_again),
               papers_rule: row.papers_rule === true
            });
            setRequest(row);
            setAnswers({ ...(row.answers ?? {}), ...(readDraft(token) ?? {}) });
            // Opened again after a send: first what the server says about it, then the page. Else it was drawn and pushed about a second later.
            if (row.stage === 'submitted')
               return void settled(loadAsk()).then(() => {
                  if (!cancelled) setStage(row.stage);
               });
            setStage(row.stage);
         });
      return () => {
         cancelled = true;
      };
   }, [preview, token]);

   // The promise has its own card and its own button.
   const items = useMemo(() => (request?.items ?? []).filter((i) => i.kind !== 'promise'), [request]);
   const fileCounts = useMemo(() => {
      const counts: Record<string, number> = { ...(request?.file_counts ?? {}) };
      for (const p of picked) if (!p.error) counts[p.item] = (counts[p.item] ?? 0) + 1;
      return counts;
   }, [picked, request]);
   const missing = missingItems(items, answers, fileCounts);
   // Asked again: the old files are still here, so "nothing missing" says nothing. Something new has to come with it.
   const askedAgain = Boolean(request?.ask_again);
   const changedIds = useMemo(() => {
      const newFiles: Record<string, number> = {};
      for (const p of picked) if (!p.error) newFiles[p.item] = (newFiles[p.item] ?? 0) + 1;
      return changedItems(items, request?.answers, answers, newFiles);
   }, [answers, items, picked, request]);
   const needsNew = askedAgain && !changedIds.length;
   const leftCount = missing.length + (needsNew ? 1 : 0);
   const totalCount = items.length + (askedAgain ? 1 : 0);
   const doneCount = totalCount - leftCount;

   const setAnswer = (id: string, patch: Partial<ProofAnswers[string]>) => {
      setAnswers((prev) => {
         const next = { ...prev, [id]: { ...prev[id], ...patch } };
         if (!preview) writeDraft(token, next);
         return next;
      });
   };

   const addFiles = (item: string, list: FileList | null) => {
      if (!list?.length) return;
      picker.setBlocked(false);
      const already = picked.filter((p) => p.item === item).length;
      setOverFull(already + list.length > MAX_FILES_PER_ITEM ? item : null);
      const next = Array.from(list)
         .slice(0, MAX_FILES_PER_ITEM - already)
         .map((file, i) => ({
            key: `${Date.now()}-${item}-${i}`,
            item,
            file,
            preview: /^image\/(jpeg|png|webp)$/.test(file.type) ? URL.createObjectURL(file) : null,
            error: !ACCEPTED.has(file.type) ? 'Use a photo or PDF' : file.size > MAX_BYTES ? 'Max 10 MB' : null
         }));
      setPicked((prev) => [...prev, ...next]);
      if (!preview)
         trackProofLink('proof_link_pick', { item: askedCode(item), files: next.length, refused: next.filter((p) => p.error).length });
      setAnswer(item, { missing: false });
      const input = inputs.current[item];
      if (input) input.value = '';
   };

   const good = picked.filter((p) => !p.error);

   /**
    * A send the server refused: what does it ask for now? A list that changed while this page was open (a paper came in
    * another way) is shown with the photos that still fit, and what changed is said. True = that was it.
    */
   const refreshed = async (): Promise<boolean> => {
      const { data } = await getSupabaseBrowserClient().rpc('get_proof_request', { p_token: token });
      const row = data as Request | null;
      if (!row) return false;
      if (row.stage === 'submitted' || row.stage === 'done') {
         setRequest(row);
         setStage(row.stage);
         return true;
      }
      const change =
         row.stage === 'open'
            ? linkChange(
                 items,
                 row.items.filter((i) => i.kind !== 'promise'),
                 row.on_file
              )
            : null;
      if (!change) return false;
      const next = {
         ...(row.answers ?? {}),
         ...Object.fromEntries(Object.entries(answers).filter(([id]) => change.kept.includes(id)))
      };
      setRequest(row);
      setAnswers(next);
      writeDraft(token, next);
      setPicked((prev) => prev.filter((p) => change.kept.includes(p.item)));
      setShowMissing(false);
      setChanged(change);
      setStage('open');
      return true;
   };

   /** What is still missing comes into view and shakes, on every tap: it may be on the screen already, and then nothing moved. */
   const pointAt = (id: string) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      // After the red border is drawn: that sets the class anew.
      window.setTimeout(() => {
         el.classList.remove('connect-shake');
         void el.offsetWidth;
         el.classList.add('connect-shake');
      }, 0);
   };
   const send = async () => {
      if (request?.items.some((i) => i.kind === 'promise')) {
         setError('Please sign your promise first, above.');
         return;
      }
      if (!preview && (missing.length || needsNew))
         trackProofLink('proof_link_not_ready', { missing: missing.map((i) => askedCode(i.id)), needs_new: needsNew });
      if (missing.length) {
         setShowMissing(true);
         pointAt(`item-${missing[0].id}`);
         return;
      }
      if (needsNew) {
         setShowMissing(true);
         pointAt('ask-again');
         return;
      }
      const sending = {
         items: items.map((i) => askedCode(i.id)),
         cant: items.filter((i) => i.kind === 'proof' && answers[i.id]?.missing).map((i) => askedCode(i.id)),
         files: good.length
      };
      trackProofLink('proof_link_send', sending);
      setStage('sending');
      setSentCount(0);
      setError(null);
      setChanged(null);
      const supabase = getSupabaseBrowserClient();
      const files: Array<{ item: string; path: string; name: string; mime: string; size: number }> = [];
      let failed = 0;
      for (const p of good) {
         const safeName = p.file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'file';
         // Sending again after a failure uploads only what is missing.
         const path = await keptUpload(`${token}/${p.item}`, {
            bucket: 'proof-requests',
            file: p.file,
            makePath: () => `${token}/${p.item}/${crypto.randomUUID()}-${safeName}`,
            contentType: p.file.type
         });
         if (!path) failed += 1;
         else files.push({ item: p.item, path, name: p.file.name.slice(0, 200), mime: p.file.type, size: p.file.size });
         setSentCount((n) => n + 1);
      }
      if (failed) {
         trackProofLink('proof_link_failed', { why: 'upload', files: failed });
         setError('Some files didn’t upload. Check your connection and try again.');
         setStage('open');
         return;
      }
      const clean: ProofAnswers = {};
      for (const item of items) {
         const a = answers[item.id];
         if (a) clean[item.id] = { text: a.text?.trim() || undefined, missing: item.kind === 'proof' ? Boolean(a.missing) : undefined };
      }
      const { error: submitError } = await supabase.rpc('submit_proof_request', { p_token: token, p_answers: clean, p_files: files });
      // Kept only when the database said no. Closed can mean that the send before this one was recorded: they go up fresh.
      if (!submitError || !stillUsable(submitError) || /closed/i.test(submitError.message)) forgetKept(good.map((p) => p.file));
      if (submitError) {
         trackProofLink('proof_link_failed', { why: /closed/i.test(submitError.message) ? 'closed' : 'submit' });
         if (await refreshed().catch(() => false)) return;
         setError(
            /closed/i.test(submitError.message)
               ? 'This link is closed. Message us on Facebook and we’ll help.'
               : 'Couldn’t send. Check your connection and try again.'
         );
         setStage('open');
         return;
      }
      trackProofLink('proof_link_sent', sending);
      writeDraft(token, null);
      setChecking(files.some((f) => f.mime === 'application/pdf'));
      void loadLockedLink();
      setLinkOpened(false);
      // Right away from what just went up; the server's own numbers replace it.
      setRequest((prev) => (prev ? { ...prev, answers: clean, file_counts: fileCounts, ask_again: null } : prev));
      // "Sending…" stays until the server has said what comes next, so "Sent" comes once and whole (it jumped by half a screen, CLS 0.17 to 0.5).
      // One limit for both, and in this order: reloadSent is what turns the page to "Sent".
      await settled(
         loadAsk()
            .catch(() => undefined)
            .then(reloadSent)
      );
      setPicked([]);
      setStage('submitted');
   };

   const facebookButton = (
      <a
         className="flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-2 border-[#e2dcee] bg-white px-4 text-[15px] font-bold text-[#6b55f7] dark:border-[#3a2d4f] dark:bg-transparent dark:text-[#b4a6ff]"
         href={facebookHref()}
         rel="noreferrer"
         target="_blank"
      >
         <MessageCircle aria-hidden="true" className="size-5" strokeWidth={2.2} />
         Message us on Facebook
      </a>
   );

   const nothingOpen = isSent && !ask && !reading && !checking && !lockedLink && !lockedBox && !pdfLocked && !rowReading;
   const canOpenMore = nothingOpen && canAdd;
   // Gone for a while (our AI reads, a question came up): it comes back closed.
   useEffect(() => {
      if (!canOpenMore) setMoreOpen(false);
   }, [canOpenMore]);
   const proofItems = items.filter((i) => i.kind === 'proof');
   // Read, and not enough yet: said here at once, with the way to add the rest. Each of these has its own card.
   const moreItems = nothingOpen ? proofItems.filter((i) => request?.rows?.[i.id] === 'more') : [];
   const needsMore = moreItems.length > 0;
   const otherItems = proofItems.filter((i) => !moreItems.includes(i));
   const openPicker = (id: string, field = id) => {
      setPickFor(id);
      picker.setBlocked(false);
      picker.open(inputs.current[field]);
   };
   /**
    * "Add" on one paper, from its card or its guide. Sent already: into the same link (add_more_proof). A link the papers rule made
    * takes nothing after the send (proof_takes_more): then their own page for what we still need (moodeng.app/papers).
    */
   const startAdd = (id: string) => {
      if (!isSent) return openPicker(id);
      if (!preview) trackProofLink('proof_row_more_tap', { item: askedCode(id), here: canAdd });
      if (canAdd) openPicker(id, `more-${id}`);
      else navigate('/papers');
   };
   const moreAdder = (item: ProofItem, label = 'Add photo or PDF', onTap = () => openPicker(item.id, `more-${item.id}`)) => (
      <>
         <button className={addClass} disabled={moreState === 'busy'} onClick={onTap} type="button">
            {pickFor === item.id && (moreState === 'busy' || picker.checking) ? (
               <Loader2 aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
            ) : (
               <ImagePlus aria-hidden="true" className="size-5" strokeWidth={2.2} />
            )}
            {pickFor === item.id && moreState === 'busy' ? 'Sending…' : label}
         </button>
         <input
            accept={ACCEPT}
            data-testid={`proof-more-${item.id}`}
            hidden
            multiple
            onChange={(e) => {
               void sendMore(item.id, e.target.files);
               e.target.value = '';
            }}
            ref={(el) => {
               inputs.current[`more-${item.id}`] = el;
            }}
            type="file"
         />
         {picker.blocked && pickFor === item.id ? (
            <>
               <SendInBrowser address={window.location.href} onCamera={() => camera.current?.click()} place="proof_link" />
               <input
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                     void sendMore(item.id, e.target.files);
                     e.target.value = '';
                  }}
                  ref={camera}
                  type="file"
               />
            </>
         ) : null}
      </>
   );
   const quietLink =
      'min-h-[44px] px-3 text-[15px] font-semibold text-[#7b6b8c] underline underline-offset-4 disabled:opacity-60 dark:text-[#b9abcc]';
   const moreFailed = (
      <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
         That didn’t send. Use up to 6 photos or PDFs, 10 MB each, and try again.
      </p>
   );
   const moreBox =
      !canOpenMore || !otherItems.length ? null : !moreOpen ? (
         <button
            className={`${quietLink} self-center`}
            data-testid="proof-more-open"
            onClick={() => {
               if (!preview) trackProofLink('proof_link_more_opened', { items: otherItems.map((i) => askedCode(i.id)) });
               setMoreState('idle');
               setPickFor(null);
               setMoreOpen(true);
            }}
            type="button"
         >
            Add another paper
         </button>
      ) : (
         <section className="flex flex-col gap-3 rounded-[20px] bg-white p-5 dark:bg-dv2-card" data-testid="proof-more">
            <div>
               <p className="text-[17px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]">Add another paper</p>
               <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                  Only if the team asked you for one more.
               </p>
            </div>
            {otherItems.map((item, _, all) => (
               <div className="flex flex-col gap-1.5" key={item.id}>
                  {all.length > 1 || needsMore ? (
                     <p className="text-[15px] font-semibold text-[#594d65] dark:text-[#d9cfe8]">
                        {paperText(item.label, ownLang, locale)}
                     </p>
                  ) : null}
                  {moreAdder(item)}
               </div>
            ))}
            {moreState === 'failed' && !moreItems.some((i) => i.id === pickFor) ? moreFailed : null}
            <button className={`${quietLink} self-center`} disabled={moreState === 'busy'} onClick={() => setMoreOpen(false)} type="button">
               Close
            </button>
         </section>
      );

   const card = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
   const papers = request?.papers_rule === true;
   const waiting = papers || waits || request?.request_waits === true;
   // One question to someone who applied and had no call yet (New applicants → Ask them).
   const applicantAsk = isApplicantAsk(request?.items);
   // Works for a betting site: the receipts behind payments we picked (agentProof.ts). It can go to someone turned down
   // too, so it never says how their application stands.
   const agentAsk = isAgentLink(request?.items);
   const promise = request?.items.some((i) => i.kind === 'promise') ? request.promise : undefined;
   const signed = stage === 'done' && request?.items.some((i) => i.kind === 'promise');
   // Sent, read, and nothing is asked of them: the team looks at it next.
   const withTeam = isSent && !reading && !checking && !ask && !lockedAsk && !linkAsk && !needsMore && !rowReading;
   const onFile = papers ? (request?.on_file ?? []) : [];
   const lockedAsked = Boolean(lockedAsk || linkAsk);
   const promiseLink = request?.items.some((i) => i.kind === 'promise') === true;
   const nothingAsked =
      !promiseLink && !lockedAsked && !needsMore && request?.submitted_at !== null && (stage === 'done' || (stage === 'submitted' && !ask));
   const showsWait = isSent && (reading || rowReading) && !ask && !lockedAsked;
   const got = items.flatMap((item) => {
      const files = item.kind === 'proof' ? (request?.file_counts?.[item.id] ?? 0) : 0;
      const answer = request?.answers?.[item.id];
      // "I can't get this" comes with their reason, so it is looked at before the written answer.
      const line = files
         ? files === 1
            ? '1 file'
            : `${files} files`
         : answer?.missing
           ? 'You told us you can’t get this'
           : answer?.text?.trim()
             ? 'Answered'
             : null;
      if (!line) return [];
      const look = (isSent && item.kind === 'proof' && request?.rows?.[item.id]) || 'ok';
      // One whole string: split in pieces it can't be translated.
      const said = !files ? line : look === 'more' ? `${line} · not complete yet` : look === 'reading' ? `${line} · reading it now` : line;
      return [{ id: item.id, label: paperText(item.label, ownLang, locale), line: said, look }];
   });
   // Two ways to say it: with a place to add the rest on this page, and without.
   const moreLine =
      moreItems.length > 1
         ? canAdd
            ? 'Some papers are not complete yet. You can add the rest right here.'
            : 'Some papers are not complete yet.'
         : canAdd
           ? 'One paper is not complete yet. You can add the rest right here.'
           : 'One paper is not complete yet.';

   /** What a card asks for: the fix card when we know what was wrong, else the paper's name with `lead` before it. */
   const askHead = (
      item: ProofItem,
      lead: ReactNode,
      with_: { pdfCard: FaultCardWords | null; howTo: ReturnType<typeof gcashPdfGuide> | null; fix: DoorCard | null }
   ) =>
      with_.pdfCard ? (
         with_.howTo ? (
            <AppGuide
               at={{ place: 'proof', paper: 'papers_history', code: 'web_pay', variant: 'plain' }}
               language={ownLang}
               onBack={() => setHowOpen(false)}
               onButton={() => {
                  setHowOpen(false);
                  startAdd(item.id);
               }}
               spec={with_.howTo}
            />
         ) : (
            <div id={`item-${item.id}-label`}>
               <FaultCard fault={with_.pdfCard} skipTranslate={ownLang === 'fil'} />
            </div>
         )
      ) : with_.fix ? (
         <div id={`item-${item.id}-label`}>
            <DoorFault
               card={with_.fix}
               language={ownLang}
               onOpen={(open) => setGuideItem((now) => (open ? item.id : now === item.id ? null : now))}
               onSend={() => startAdd(item.id)}
               paperName={paperText(item.label, ownLang, locale)}
               place="proof"
               preview={Boolean(preview)}
            />
         </div>
      ) : (
         <div className="flex items-start gap-3">
            {lead}
            <div className="min-w-0">
               <h2 className="text-[17px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]" id={`item-${item.id}-label`}>
                  {paperText(item.label, ownLang, locale)}
               </h2>
               {item.hint ? (
                  <p className="mt-0.5 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                     {paperText(item.hint, ownLang, locale)}
                  </p>
               ) : null}
            </div>
         </div>
      );
   const howLink = (
      <button
         className="-my-1.5 min-h-11 self-start pr-4 text-left text-[15px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]"
         data-i18n-skip={ownLang === 'fil' ? true : undefined}
         data-testid="web-pay-how"
         onClick={() => setHowOpen(true)}
         type="button"
      >
         {APP_GUIDE_COPY[ownLang].from('GCash')}
      </button>
   );
   /**
    * A payslip / history ask: what to send, ✓ / ✗, until they pick a file. A tap opens the example sheet, or the picker when the
    * sheet's "whole month" would not fit the ask.
    */
   const askStrip = (item: ProofItem) => {
      const pics = item.kind === 'proof' ? guideForAsk(item) : null;
      if (!pics) return null;
      const guide = pics.guide;
      return (
         <GuideStrip
            describedBy={`item-${item.id}-label`}
            label={pics.twoMonths ? TWO_MONTHS_COPY[ownLang].sheetTitle : pics.sheet ? sheetFor(guide, ownLang).title : 'Add photo or PDF'}
            onOpen={() => {
               if (pics.sheet) return setGuideSheet({ item: item.id, guide, twoMonths: pics.twoMonths });
               startAdd(item.id);
            }}
            shots={firstShots(guide, ownLang)}
         />
      );
   };
   /** The same card as on the open link, on a sent one: one for each paper that is not enough yet. */
   const moreCards = looked
      ? moreItems.map((item) => {
           const pdfCard = item.id === WEB_PAY_ROW ? webPayCard(ownLang) : null;
           const howTo = pdfCard && howOpen ? gcashPdfGuide(webPayDays(item.run?.from), ownLang) : null;
           const found = pdfCard || otherLanguage(locale) ? null : rowCard(rowOfItem(myPapers, item.id), ownLang);
           const fix = found?.fault ? found : null;
           const label = pdfCard ? pdfCard.button : 'Add photo or PDF';
           return (
              <section className={card} data-testid={`proof-need-${item.id}`} id={`item-${item.id}`} key={item.id}>
                 {askHead(item, <span className="mt-px">{ROW_MARK.more}</span>, { pdfCard, howTo, fix })}
                 <div className={howTo || (fix && guideItem === item.id) ? 'hidden' : 'flex flex-col gap-3'}>
                    {pdfCard ? howLink : null}
                    {fix ? null : askStrip(item)}
                    {canAdd ? (
                       moreAdder(item, label, () => startAdd(item.id))
                    ) : (
                       <Link
                          className={addClass}
                          onClick={() => {
                             if (!preview) trackProofLink('proof_row_more_tap', { item: askedCode(item.id), here: false });
                          }}
                          to="/papers"
                       >
                          <ImagePlus aria-hidden="true" className="size-5" strokeWidth={2.2} />
                          {label}
                       </Link>
                    )}
                    {moreState === 'failed' && pickFor === item.id ? moreFailed : null}
                 </div>
              </section>
           );
        })
      : null;

   return (
      <div className="min-h-screen bg-dv2-page">
         {guideSheet ? (
            <GuideSheet
               button="Add photo or PDF"
               closeLabel={guideWords('en').close}
               onClose={() => setGuideSheet(null)}
               onPick={() => {
                  const id = guideSheet.item;
                  setGuideSheet(null);
                  startAdd(id);
               }}
               spec={
                  guideSheet.twoMonths
                     ? { title: TWO_MONTHS_COPY[ownLang].sheetTitle, helper: TWO_MONTHS_COPY[ownLang].sheetHelper }
                     : sheetFor(guideSheet.guide, ownLang)
               }
            >
               {guideSheet.twoMonths ? (
                  <TwoMonthsBody
                     language={ownLang}
                     max={MAX_FILES_PER_ITEM}
                     paper={{ hint: items.find((i) => i.id === guideSheet.item)?.hint ?? '' }}
                  />
               ) : undefined}
            </GuideSheet>
         ) : null}
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-28">
            <header className="flex h-16 items-end justify-center pb-1">
               <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                  {promise
                     ? promise.terms === 'limit'
                        ? 'Your agreement'
                        : 'Your promise'
                     : nothingAsked
                       ? 'Sent ✓'
                       : (isSent && ask && !promiseLink) || needsMore || waiting || applicantAsk || agentAsk
                         ? 'One more thing'
                         : 'Finish your application'}
               </h1>
            </header>

            {stage === 'loading' ? (
               <div className="mt-4 h-[260px] animate-pulse rounded-[16px] bg-[#ece9f1] dark:bg-dv2-card" aria-busy="true" />
            ) : null}

            {stage === 'not_found' || stage === 'expired' ? (
               <div className={card}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.missed}
                     title={stage === 'expired' ? 'This link has expired' : 'We can’t find this link'}
                     subtitle="Message us on Facebook and we’ll send you a new one."
                  />
                  {facebookButton}
               </div>
            ) : null}

            {stage === 'open' && request ? (
               <>
                  <div className={card}>
                     {agentAsk ? (
                        <ConnectHero
                           image={CONNECT_HIPPOS.hello}
                           title={HI[locale](request.first_name)}
                           subtitle="You told us you are an agent. Please show us that this money was for your players. It takes about 5 minutes."
                        />
                     ) : waiting || applicantAsk ? (
                        <ConnectHero
                           image={CONNECT_HIPPOS.hello}
                           title={HI[locale](request.first_name)}
                           subtitle={
                              applicantAsk && !waiting
                                 ? 'Your application is waiting, not rejected. One question from the team:'
                                 : 'Your request is waiting, not rejected.'
                           }
                        />
                     ) : (
                        <ConnectHero
                           image={CONNECT_HIPPOS.hello}
                           title={`${HI[locale](request.first_name)} ${ONE_LAST_STEP[locale]}`}
                           subtitle={
                              isCallFollowup(request.items)
                                 ? 'Please send proof of what you told us on the call. It takes about 2 minutes.'
                                 : 'Please send what we ask for below. It takes about 2 minutes.'
                           }
                        />
                     )}
                     {onFile.length ? (
                        <ul className="flex flex-col gap-2">
                           {onFile.map((label) => (
                              <PaperRow
                                 key={label}
                                 label={paperText(label, ownLang, locale)}
                                 line="We have this"
                                 lineClass="text-[#2f8a3c]"
                              />
                           ))}
                        </ul>
                     ) : null}
                     {request.ask_again ? (
                        <div
                           className={`rounded-[16px] border-2 bg-[#fff6e5] px-4 py-3 text-[15px] leading-[21px] text-[#6a4a12] dark:bg-[#33270f] dark:text-[#f3d9a4] ${showMissing && needsNew ? 'border-[#f2b8b5]' : 'border-transparent'}`}
                           id="ask-again"
                        >
                           <p className="whitespace-pre-line">
                              <b>We still need:</b> {request.ask_again}
                           </p>
                           {needsNew ? (
                              <p className="mt-1.5 text-[14px] leading-[19px]">Add it below. We already have the files you sent before.</p>
                           ) : null}
                        </div>
                     ) : request.message ? (
                        <div className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[15px] leading-[21px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
                           <b>From the Moodeng team:</b> {request.message}
                        </div>
                     ) : null}
                     <div hidden={!items.length}>
                        <div className="mb-1.5 flex justify-between text-[13px] font-bold text-[#7b6b8c] dark:text-[#b9abcc]">
                           {/* One whole string each: split in pieces they can't be translated. */}
                           <span>{`${doneCount} of ${totalCount} done`}</span>
                           {leftCount ? <span>{`${leftCount} left`}</span> : <span className="text-[#2f8a3c]">Ready to send ✓</span>}
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ece6f6] dark:bg-[#2a2235]">
                           <div
                              className="h-full rounded-full bg-[#6b55f7] transition-[width] duration-300"
                              style={{ width: `${(doneCount / Math.max(1, totalCount)) * 100}%` }}
                           />
                        </div>
                     </div>
                  </div>

                  {promise ? (
                     <SignPromise
                        initialLanguage={ownLang}
                        onSign={async (name, language) => {
                           if (preview) return { ok: true };
                           const { data, error: signError } = await getSupabaseBrowserClient().rpc(
                              'sign_proof_promise' as never,
                              { p_token: token, p_name: name, p_lang: language } as never
                           );
                           if (signError) return { ok: false, problem: signProblem((signError as { message: string }).message) };
                           return { ok: true, more: (data as { more?: boolean } | null)?.more === true };
                        }}
                        onSigned={(more) => {
                           if (more)
                              setRequest((r) => (r ? { ...r, promise: undefined, items: r.items.filter((i) => i.kind !== 'promise') } : r));
                           else setStage('done');
                        }}
                        text={promise}
                     />
                  ) : null}
                  {items.some((i) => i.kind !== 'question') ? <OriginalsOnly /> : null}
                  {items.map((item, index) => {
                     const a = answers[item.id] ?? {};
                     const isMissing = missing.some((m) => m.id === item.id);
                     const flagged = showMissing && isMissing;
                     // Asked again: a green tick only for what is new, or the old files look like the answer.
                     const isDone = !isMissing && (!askedAgain || changedIds.includes(item.id));
                     const mine = picked.filter((p) => p.item === item.id);
                     const earlier = request.file_counts?.[item.id] ?? 0;
                     const pdfCard = item.id === WEB_PAY_ROW ? webPayCard(ownLang) : null;
                     const AddIcon = pdfCard ? FileText : ImagePlus;
                     const fix =
                        !pdfCard && !a.missing && !mine.length && !otherLanguage(locale)
                           ? rowCard(rowOfItem(myPapers, item.id), ownLang)
                           : null;
                     const howTo = pdfCard && howOpen && !a.missing ? gcashPdfGuide(webPayDays(item.run?.from), ownLang) : null;
                     return (
                        <section
                           className={`${card} border-2 ${flagged ? 'border-[#f2b8b5]' : isDone ? 'border-[#bfe6c6] dark:border-[#24502f]' : 'border-transparent'}`}
                           id={`item-${item.id}`}
                           key={item.id}
                        >
                           {askHead(
                              item,
                              <span
                                 className={`grid size-8 shrink-0 place-items-center rounded-full text-[15px] font-bold ${isDone ? 'bg-[#4aa256] text-white' : 'bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2140]'}`}
                              >
                                 {isDone ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : index + 1}
                              </span>,
                              { pdfCard, howTo, fix }
                           )}
                           {listOf(item).length ? <PickedPayments list={listOf(item)} locale={locale} /> : null}

                           {item.kind === 'question' ? (
                              <textarea
                                 aria-label={item.label}
                                 className={`${fieldClass} min-h-[84px] resize-y`}
                                 maxLength={1000}
                                 onChange={(e) => setAnswer(item.id, { text: e.target.value })}
                                 placeholder="Type your answer"
                                 value={a.text ?? ''}
                              />
                           ) : a.missing ? (
                              <div className="flex flex-col gap-2">
                                 <textarea
                                    aria-describedby={`item-${item.id}-label`}
                                    aria-label="Tell us why, or what you can send instead"
                                    className={`${fieldClass} min-h-[84px] resize-y`}
                                    maxLength={1000}
                                    onChange={(e) => setAnswer(item.id, { text: e.target.value })}
                                    placeholder="Tell us why, or what you can send instead"
                                    value={a.text ?? ''}
                                 />
                                 <button
                                    className="self-start text-[14px] font-semibold text-[#6b55f7] underline dark:text-[#b4a6ff]"
                                    // A bill's answer is whose name is on it, never a reason (and the other way round).
                                    onClick={() =>
                                       setAnswer(item.id, asksWhoseName(item) ? { missing: false, text: '' } : { missing: false })
                                    }
                                    type="button"
                                 >
                                    I can send it after all
                                 </button>
                              </div>
                           ) : (
                              // Behind the guide it is only hidden: the guide's button opens this row's own file picker.
                              <div className={howTo || (fix && guideItem === item.id) ? 'hidden' : 'flex flex-col gap-3'}>
                                 {pdfCard && !mine.length ? howLink : null}
                                 {earlier ? (
                                    <p
                                       className={`text-[14px] font-semibold ${askedAgain ? 'text-[#7b6b8c] dark:text-[#b9abcc]' : 'text-[#2f8a3c]'}`}
                                    >
                                       {askedAgain ? '' : '✓ '}
                                       <span>{`${earlier} ${earlier === 1 ? 'file' : 'files'} sent before`}</span>
                                    </p>
                                 ) : null}
                                 {mine.length ? (
                                    <ul className="grid grid-cols-3 gap-2">
                                       {mine.map((p) => (
                                          <li
                                             className={`relative aspect-[3/4] overflow-hidden rounded-[12px] border-2 ${p.error ? 'border-[#f2b8b5] bg-[#fff4f3]' : 'border-[#e2dcee] bg-[#f6f5f9] dark:border-[#3a2d4f] dark:bg-[#1b1526]'}`}
                                             key={p.key}
                                          >
                                             {p.preview ? (
                                                <BigPicture className="block size-full cursor-zoom-in" label={p.file.name} own src={p.preview}>
                                                   <img alt="" className="size-full object-cover" src={p.preview} />
                                                </BigPicture>
                                             ) : (
                                                <span className="flex size-full flex-col items-center justify-center gap-1 px-1 text-center text-[11px] font-semibold text-[#7b6b8c]">
                                                   <FileText aria-hidden="true" className="size-6" strokeWidth={2} />
                                                   <span className="line-clamp-2 break-all">{p.file.name}</span>
                                                </span>
                                             )}
                                             {p.error ? (
                                                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#c0392b] px-1 py-0.5 text-center text-[11px] font-bold text-white">
                                                   {p.error}
                                                </span>
                                             ) : null}
                                             <button
                                                aria-label={`${REMOVE[locale]} ${p.file.name}`}
                                                className="absolute right-1 top-1 grid size-8 place-items-center rounded-full bg-black/60 text-white before:absolute before:-inset-1.5 before:content-['']"
                                                onClick={() => setPicked((prev) => prev.filter((x) => x.key !== p.key))}
                                                type="button"
                                             >
                                                <X aria-hidden="true" className="size-4" strokeWidth={3} />
                                             </button>
                                          </li>
                                       ))}
                                    </ul>
                                 ) : null}
                                 {mine.length ? null : askStrip(item)}
                                 {overFull === item.id ? (
                                    <p className="text-[14px] font-semibold text-[#b4540a] dark:text-[#ffb067]" role="alert">
                                       {`That’s ${MAX_FILES_PER_ITEM}, the most here at one time. Send these first, then add the rest.`}
                                    </p>
                                 ) : null}
                                 {mine.length < MAX_FILES_PER_ITEM ? (
                                    <>
                                       <button className={addClass} onClick={() => openPicker(item.id)} type="button">
                                          {picker.checking && pickFor === item.id ? (
                                             <Loader2 aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />
                                          ) : (
                                             <AddIcon aria-hidden="true" className="size-5" strokeWidth={2.2} />
                                          )}
                                          {mine.length || (earlier && !askedAgain)
                                             ? 'Add more'
                                             : pdfCard
                                               ? pdfCard.button
                                               : earlier
                                                 ? 'Add a new photo or PDF'
                                                 : 'Add photo or PDF'}
                                       </button>
                                       <input
                                          accept={ACCEPT}
                                          aria-label="Add photo or PDF"
                                          hidden
                                          multiple
                                          onChange={(e) => addFiles(item.id, e.target.files)}
                                          ref={(el) => {
                                             inputs.current[item.id] = el;
                                          }}
                                          type="file"
                                       />
                                       {picker.blocked && pickFor === item.id ? (
                                          <>
                                             <SendInBrowser
                                                address={window.location.href}
                                                onCamera={() => camera.current?.click()}
                                                place="proof_link"
                                             />
                                             <input
                                                accept="image/*"
                                                capture="environment"
                                                hidden
                                                onChange={(e) => addFiles(item.id, e.target.files)}
                                                ref={camera}
                                                type="file"
                                             />
                                          </>
                                       ) : null}
                                    </>
                                 ) : null}
                                 {pdfCard ? null : asksWhoseName(item) ? (
                                    mine.length || earlier ? (
                                       <WhoseName onChange={(text) => setAnswer(item.id, { text })} text={a.text} />
                                    ) : null
                                 ) : (
                                    <input
                                       aria-describedby={`item-${item.id}-label`}
                                       aria-label="Anything to add? (optional)"
                                       className={fieldClass}
                                       maxLength={1000}
                                       onChange={(e) => setAnswer(item.id, { text: e.target.value })}
                                       placeholder="Anything to add? (optional)"
                                       value={a.text ?? ''}
                                    />
                                 )}
                                 {mine.length || (earlier && !askedAgain) ? null : (
                                    <button
                                       className="-my-1.5 min-h-11 self-start pr-4 text-[14px] font-semibold text-[#7b6b8c] underline dark:text-[#b9abcc]"
                                       onClick={() => {
                                          if (!preview) trackProofLink('proof_link_cant', { item: askedCode(item.id) });
                                          setAnswer(item.id, asksWhoseName(item) ? { missing: true, text: '' } : { missing: true });
                                       }}
                                       type="button"
                                    >
                                       I don’t have this
                                    </button>
                                 )}
                              </div>
                           )}
                           {flagged ? (
                              <p className="text-[14px] font-semibold text-[#c0392b]">
                                 {item.kind === 'question'
                                    ? 'Please answer this one.'
                                    : a.missing
                                      ? 'Please tell us why.'
                                      : fileCounts[item.id] > 0
                                        ? 'Tell us whose name is on it.'
                                        : 'Add a photo or PDF, or tap “I don’t have this”.'}
                              </p>
                           ) : null}
                        </section>
                     );
                  })}

                  {openedLine}
                  {linkAsk}
                  {lockedAsk}

                  {items.length ? (
                     <p className="flex items-start gap-2 px-2 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">
                        <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
                        Sent privately. Only the Moodeng team sees it, never lenders.
                     </p>
                  ) : null}
                  {/* Send stays on the screen (2026-12-25): the page is 2 to 2.5 phone screens long, the button was at the
                      very end, and 5 of 21 people who opened a link in two weeks sent nothing. What it says when
                      something is missing shows with it. */}
                  {/* The open guide has its own button. */}
                  {items.length && !howOpen && !guideItem ? (
                     <div
                        className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-[20px] bg-white p-3 shadow-[0_2px_18px_rgba(59,47,74,0.18)] dark:bg-dv2-card dark:shadow-[0_2px_18px_rgba(0,0,0,0.5)]"
                        data-testid="proof-send-bar"
                     >
                        {error ? <p className="text-[14px] font-semibold text-[#c0392b]">{error}</p> : null}
                        {showMissing && missing.length ? (
                           // Right above the button they tapped: which one is left, by its name.
                           <p
                              className="line-clamp-2 text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]"
                              data-testid="proof-left"
                              role="alert"
                           >
                              <span>Still needed:</span> <span>{paperText(missing[0].label, ownLang, locale)}</span>
                           </p>
                        ) : null}
                        {showMissing && needsNew && !missing.length ? (
                           <p className="text-[14px] font-semibold text-[#c0392b]" role="alert">
                              Please add the new photo or PDF first. If you can’t, tap “I don’t have this” and tell us why.
                           </p>
                        ) : null}
                        {changed ? (
                           <div
                              className="rounded-[16px] bg-[#fff6e5] px-4 py-3 text-[15px] leading-[21px] text-[#6a4a12] dark:bg-[#33270f] dark:text-[#f3d9a4]"
                              role="status"
                           >
                              {locale === 'en' ? <p className="font-semibold">{changed.en}</p> : null}
                              {locale === 'en' || ownLang === 'fil' ? null : (
                                 // Bahasa, Thai, Vietnamese: every lead and paper name is a piece of its own, so the page can translate each.
                                 <>
                                    <p className="font-semibold">This list changed.</p>
                                    {changed.said.map((part) => (
                                       <p className="font-semibold" key={part.lead}>
                                          <span>{part.lead}</span>
                                          {part.labels.map((label, i) => (
                                             <span key={`${i}-${label}`}>
                                                {i ? ', ' : ' '}
                                                <span>{paperText(label, 'en', locale)}</span>
                                             </span>
                                          ))}
                                       </p>
                                    ))}
                                 </>
                              )}
                              {locale === 'en' || ownLang === 'fil' ? (
                                 <p className={ownLang === 'fil' ? 'font-semibold' : 'mt-1 text-[14px]'} data-i18n-skip="">
                                    {changed.fil}
                                 </p>
                              ) : null}
                           </div>
                        ) : null}
                        {leftCount ? (
                           // Something is missing: a tap takes them to it.
                           <PrimaryButton onClick={() => void send()}>{`Send (${leftCount} left)`}</PrimaryButton>
                        ) : (
                           // A slide, not the folder: the bar stays low on a small phone.
                           <SlideAcross
                              button={papers ? 'Send now' : 'Send to the team'}
                              doing={good.length ? 'Sending your papers…' : 'Sending your answers…'}
                              label="Slide to send to the team"
                              onGo={send}
                              onTry={(end) => trackProofLink('proof_send_slide', { end, files: good.length })}
                           />
                        )}
                     </div>
                  ) : null}
               </>
            ) : null}

            {stage === 'sending' ? (
               <div className={card}>
                  <ConnectHero title="Sending…" subtitle="Keep this screen open for a moment." />
                  <HippoStory
                     caption={good.length ? `Uploading ${Math.min(sentCount + 1, good.length)} of ${good.length}` : 'Sending your answers'}
                     kind="docsend"
                     tone="light"
                  />
                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#ece6f6] dark:bg-[#2a2235]">
                     <div
                        className="h-full rounded-full bg-[#6b55f7] transition-[width] duration-300"
                        style={{ width: `${Math.max(8, (sentCount / Math.max(1, good.length)) * 100)}%` }}
                     />
                  </div>
                  <p className="text-[14px] font-medium leading-[19px] text-[#594d65] dark:text-[#d9cfe8]">{WAIT_COPY.again[ownLang]}</p>
               </div>
            ) : null}

            {stage === 'submitted' || stage === 'done' ? openedLine : null}
            {stage === 'submitted' || stage === 'done' ? linkAsk : null}
            {stage === 'submitted' || stage === 'done' ? lockedAsk : null}
            {leftOut ? (
               <p
                  className="px-2 text-[14px] font-semibold leading-[19px] text-[#8a5a00] dark:text-[#f5c542]"
                  data-testid="proof-left-out"
                  role="alert"
               >
                  {ask || canOpenMore || stage === 'open'
                     ? `We took the first ${LINK_MAX_FILES}. Please add the rest too.`
                     : `We took the first ${LINK_MAX_FILES}. Message us to send the rest.`}
               </p>
            ) : null}
            {askBox}
            {stage === 'submitted' || stage === 'done' ? (
               <div className={card}>
                  <ConnectHero
                     film={withTeam ? <KeepFilm /> : undefined}
                     image={
                        needsMore
                           ? CONNECT_HIPPOS.hello
                           : stage === 'done' && !applicantAsk
                             ? CONNECT_HIPPOS.approved
                             : CONNECT_HIPPOS.connected
                     }
                     title={
                        signed
                           ? 'Signed ✅'
                           : stage !== 'done'
                             ? needsMore
                                ? 'We need a bit more from you'
                                : 'Thanks, we got it!'
                             : // Closed by a yes, a no or a newer question: nothing here says which.
                               applicantAsk
                               ? 'This question is closed'
                               : 'All set ✅'
                     }
                     subtitle={
                        signed
                           ? 'Thank you. We saved it.'
                           : stage === 'done'
                             ? applicantAsk
                                ? 'You don’t need to do anything here.'
                                : 'The team has checked what you sent.'
                             : lockedAsk || linkAsk
                               ? 'We still need your locked PDF, above.'
                               : checking
                                 ? 'Checking your PDF. Stay here for a minute.'
                                 : ask
                                   ? 'Please answer above, so the team can decide faster.'
                                   : reading || rowReading
                                     ? 'We’re reading it now. Stay here for a few minutes: we may have a question for you.'
                                     : needsMore
                                       ? moreLine
                                       : answered
                                         ? 'Your answer is with the team. They will message you on Facebook.'
                                         : 'The team will look at it and message you on Facebook. You don’t need to do anything else.'
                     }
                  />
                  {stage === 'submitted' && added ? (
                     <p className="text-[15px] font-bold text-[#2f8a3c]" role="status">
                        Added ✓
                     </p>
                  ) : null}
                  {stage === 'submitted' && got.length ? (
                     <div className="flex flex-col gap-2.5" data-testid="proof-got">
                        <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">What we got from you</p>
                        <ul className="flex flex-col gap-2">
                           {got.map((g) => (
                              <PaperRow
                                 key={g.id}
                                 label={g.label}
                                 line={g.line}
                                 lineClass={g.look === 'more' ? 'text-[#b4540a] dark:text-[#ffb067]' : 'text-[#7b6b8c] dark:text-[#b9abcc]'}
                                 look={g.look}
                              />
                           ))}
                        </ul>
                        {/* Not while we do ask for something, and the reading wait says it already. */}
                        {ask || lockedAsked || showsWait || needsMore ? null : (
                           <p className="text-[14px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]">{WAIT_COPY.again[ownLang]}</p>
                        )}
                     </div>
                  ) : null}
                  {showsWait ? <ReadingWait lang={ownLang} note={WAIT_COPY.again[ownLang]} /> : null}
                  {needsMore ? null : facebookButton}
               </div>
            ) : null}
            {moreCards}
            {needsMore ? facebookButton : null}
            {moreBox}
            {/* Opened from the app or from a message: there was no way from here to Home. Only for someone signed in on this phone. */}
            {stage !== 'loading' && hasStoredSession() ? (
               <a className={`${quietLink} inline-flex items-center self-center`} data-testid="proof-home" href="/dashboard">
                  Go to my dashboard
               </a>
            ) : null}
         </div>
      </div>
   );
}
