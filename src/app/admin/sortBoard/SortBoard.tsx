'use client';

import {
   type ReactNode,
   type PointerEvent as ReactPointerEvent,
   type SyntheticEvent,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState
} from 'react';

import { Check, ChevronDown, ExternalLink, GripVertical, Hourglass, MessageCircleQuestion, Undo2, X } from 'lucide-react';
import { createPortal } from 'react-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { NOT_FIT_REASONS, type SortMove, type SortResult } from '@/app/admin/applicantSorting';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import { AskQuestionBox } from '@/app/admin/sortBoard/AskQuestionBox';
import '@/app/admin/sortBoard/sortBoard.css';
import {
   appliedLine,
   ASK_MEANS,
   type AskBox,
   type AskBoxes,
   boxOf,
   canAsk,
   canSort,
   type Clean,
   LOAN_MEANS,
   mergeBox,
   movesOf,
   neighbour,
   NO_MEANS,
   NOBODY,
   notSeenWarning,
   people as peopleWord,
   type Reasons,
   settle,
   type Side,
   SIDE_ORDER,
   sideName,
   sideOf,
   type Sides,
   YES_MEANS
} from '@/app/admin/sortBoard/sortBoardModel';
import { useSortDrag } from '@/app/admin/sortBoard/useSortDrag';
import { ALL_SEEN, type NotSeen, useMaySkipSpending } from '@/app/admin/spendingSeen';

import type { AskDraft } from '../../../../supabase/functions/_shared/applicantAskWords';
import type { Applicant } from '../../../../supabase/functions/_shared/newApplicantsList';

// New applicants → Sort: drag a name (or tap a button) into Approve, Ask them or Reject. Nothing is saved or sent until
// Confirm, after a summary that names everyone. This file only shows things: the parent loads the list and sends.

/** Three lists side by side from this width of the board itself (the admin's menu takes room from the window). */
const WIDE_PX = 800;
/** On a phone Confirm opens right under the finger that opened the summary: a double tap must not send. */
const READ_FIRST_MS = 800;
const ICON: Record<Side, typeof Check> = { no: X, wait: Hourglass, ask: MessageCircleQuestion, yes: Check };
const TEST_ID: Record<Side, string> = { no: 'sort-no', wait: 'sort-wait', ask: 'sort-ask', yes: 'sort-yes' };
const SIDE_ABOUT: Record<Side, string> = {
   wait: 'Not moved. They stay waiting.',
   ask: 'Neither yes nor no yet. They get one question.',
   yes: 'They get a message to book their call.',
   no: 'Turned down, with a kind message. Final.'
};
const EMPTY: Record<Side, string> = {
   wait: 'Everyone has a side. Check the lists, then confirm.',
   ask: 'Nobody here yet. Drag a name here, or tap its Ask them button.',
   yes: 'Nobody here yet. Drag a name here, or tap its Approve for call button.',
   no: 'Nobody here yet. Drag a name here, or tap its Reject button.'
};

type Phase = 'sort' | 'review' | 'sending' | 'done';
type Props = {
   people: Applicant[];
   faces: Record<string, AdminCallFace>;
   /** All clean: their yes is for a loan, without a call. */
   clean?: Clean;
   /** Who we have not seen the spending account of, and what is missing. */
   notSeen?: NotSeen;
   onConfirm: (moves: SortMove[], onResult: (r: SortResult) => void) => Promise<SortResult[]>;
   /** The question we would ask them. Sends nothing. */
   onDraft: (screenId: string) => Promise<AskDraft>;
   onDone: () => void;
};

const noMenu = (e: SyntheticEvent) => e.preventDefault();

function Notes({ title, tone, notes }: { title: string; tone: 'good' | 'warn'; notes: string[] }) {
   if (!notes.length) return null;
   return (
      <div className="min-w-0">
         <BentoState tone={tone}>{title}</BentoState>
         <ul className="sb-notes">
            {notes.map((note) => (
               <li key={note}>{note}</li>
            ))}
         </ul>
      </div>
   );
}

/** One tap picks a reason. It folds to one chip: the reason once picked, or `closed` for the "one reason for many" pickers. */
function ReasonPicker({
   value,
   label,
   closed,
   onPick
}: {
   value: string | null;
   label: string;
   closed?: string;
   onPick: (reason: string | null) => void;
}) {
   const [open, setOpen] = useState(false);
   if (!open && (value || closed)) {
      return (
         <button
            aria-expanded={false}
            aria-label={value ? `${label}: ${value}. Change` : label}
            className="bento-chip sb-reason"
            data-picked={value ? '' : undefined}
            onClick={() => setOpen(true)}
            type="button"
         >
            <span className="min-w-0">{value ?? closed}</span>
            {value ? <span className="sb-reason-change">Change</span> : <ChevronDown aria-hidden="true" size={18} />}
         </button>
      );
   }
   return (
      <div aria-label={label} className="sb-reasons" role="group">
         {NOT_FIT_REASONS.map((reason) => (
            <button
               aria-pressed={reason === value}
               className="bento-chip sb-reason"
               key={reason}
               onClick={() => {
                  onPick(reason === value ? null : reason);
                  setOpen(false);
               }}
               type="button"
            >
               {reason}
            </button>
         ))}
      </div>
   );
}

function Person({
   a,
   face,
   loan,
   notSeen,
   side,
   open,
   lifted,
   reason,
   box,
   onPress,
   onToggle,
   onMove,
   onReason,
   onBox
}: {
   a: Applicant;
   face?: AdminCallFace;
   /** All clean: no call needed. */
   loan: boolean;
   /** The account they spend from was not seen: what is missing. */
   notSeen?: string;
   side: Side;
   open: boolean;
   lifted: boolean;
   reason: string | null;
   box: AskBox | undefined;
   onPress: (e: ReactPointerEvent<HTMLElement>) => void;
   onToggle: () => void;
   onMove: (to: Side) => void;
   onReason: (reason: string | null) => void;
   onBox: (box: AskBox) => void;
}) {
   const waiting = side === 'wait';
   const applied = appliedLine(a);
   const sortable = canSort(a);
   const standing = (
      <BentoState className="sb-standing" tone={a.standing.tone}>
         {a.standing.text}
      </BentoState>
   );
   const facts = (
      <div className="sb-facts">
         {waiting ? null : standing}
         {loan ? <BentoState tone="good">All papers in, nothing odd: no call needed</BentoState> : null}
         {notSeen ? <BentoState tone="bad">{notSeen}</BentoState> : null}
         <p className="break-words">{a.job ?? <span className="bento-dim">No job given</span>}</p>
         {a.earns ? <p className="bento-dim break-words">{a.earns.charAt(0).toUpperCase() + a.earns.slice(1)}</p> : null}
         <BentoState className="sb-applied" tone={applied.long ? 'warn' : 'plain'}>
            {applied.text}
         </BentoState>
         {a.page ? (
            <div className="sb-page">
               <p>
                  <b>We asked:</b> {a.page.asked}
               </p>
               {a.page.answer ? (
                  <p>
                     <b>They answered:</b> {a.page.answer}
                  </p>
               ) : null}
            </div>
         ) : null}
      </div>
   );
   const more = (
      <button aria-expanded={open} className="sb-more" onClick={onToggle} type="button">
         <span className="sb-more-counts">
            {a.good.length ? (
               <BentoState tone="good">
                  {a.good.length} <span className="sb-more-word">good</span>
               </BentoState>
            ) : null}
            {a.bad.length ? (
               <BentoState tone="warn">
                  {a.bad.length} <span className="sb-more-word">watch out</span>
               </BentoState>
            ) : null}
            {!a.good.length && !a.bad.length ? <span>{open ? 'Less' : 'More'}</span> : null}
         </span>
         <span className="sr-only">{open ? `Hide the notes on ${a.name}` : `Show the notes on ${a.name}`}</span>
         <ChevronDown aria-hidden="true" className="sb-chevron" />
      </button>
   );
   const details = open ? (
      <div className="sb-details" data-nodrag="">
         {waiting ? null : facts}
         <Notes notes={a.good} title="Good" tone="good" />
         <Notes notes={a.bad} title="Watch out" tone="warn" />
         {a.loanFor ? (
            <p className="break-words">
               <b>Loan for:</b> {a.loanFor}
            </p>
         ) : null}
         {a.asked ? (
            <p className="break-words">
               <b>Asked on Messenger:</b> {a.asked}
            </p>
         ) : null}
         {loan ? <p>You want a call with them anyway? Open the person and approve them for a call there.</p> : null}
         <div className="flex flex-wrap gap-x-5">
            {a.screenId ? (
               <a className="bento-link" href={`/admin/pre-screening?screen=${a.screenId}`} rel="noreferrer" target="_blank">
                  Open their answers <ExternalLink aria-hidden="true" size={16} />
               </a>
            ) : null}
            <a className="bento-link" href={`/admin/user/${a.userId}`} rel="noreferrer" target="_blank">
               Open the person <ExternalLink aria-hidden="true" size={16} />
            </a>
         </div>
      </div>
   ) : null;
   return (
      <li
         className="bento-box sb-card"
         data-lifted={lifted ? '' : undefined}
         data-person={a.userId}
         data-side={side}
         data-testid="sort-person"
         onContextMenu={noMenu}
         onPointerDown={sortable ? onPress : undefined}
      >
         {/* The row is pressed to drag and tapped to open; the real open button, for keyboards, is below. */}
         <div className="sb-head" onClick={onToggle}>
            {sortable ? (
               <span aria-hidden="true" className="sb-grip" data-grip="">
                  <GripVertical />
               </span>
            ) : null}
            <span className="sb-face-wrap">
               <BentoPhoto className="sb-face" face={face} name={a.name} />
               {a.place ? (
                  <span aria-hidden="true" className="sb-place">
                     {a.place}
                  </span>
               ) : null}
            </span>
            <div className="min-w-0 flex-1">
               <h3 className="sb-name">
                  {a.place ? <span className="sr-only">Place {a.place}: </span> : null}
                  {a.name}
               </h3>
               {waiting ? standing : null}
            </div>
         </div>
         {waiting ? (
            <>
               {facts}
               {more}
               {details}
               {sortable ? (
                  <div className="sb-actions">
                     <button
                        aria-label={`Reject ${a.name}`}
                        className="bento-btn sb-act"
                        data-act="no"
                        data-testid="sort-reject"
                        onClick={() => onMove('no')}
                        type="button"
                     >
                        <X aria-hidden="true" /> Reject
                     </button>
                     <button
                        aria-label={`Ask them: ${a.name}`}
                        className="bento-btn sb-act"
                        data-act="ask"
                        data-testid="sort-ask-them"
                        onClick={() => onMove('ask')}
                        type="button"
                     >
                        <MessageCircleQuestion aria-hidden="true" /> Ask them
                     </button>
                     <button
                        aria-label={`Approve for ${loan ? 'loan' : 'call'}: ${a.name}`}
                        className="bento-btn sb-act"
                        data-act="yes"
                        data-testid="sort-approve"
                        onClick={() => onMove('yes')}
                        type="button"
                     >
                        <Check aria-hidden="true" /> Approve for {loan ? 'loan' : 'call'}
                     </button>
                  </div>
               ) : (
                  <p className="bento-dim mt-2">No answers to decide on yet, so this person cannot be sorted here.</p>
               )}
            </>
         ) : (
            <>
               {side === 'no' ? (
                  <div className="sb-why">
                     <p className="sb-label">{reason ? 'Reason' : 'Reason (it teaches the AI, you can skip it)'}</p>
                     <ReasonPicker label={`Reason for ${a.name}`} onPick={onReason} value={reason} />
                  </div>
               ) : null}
               {side === 'ask' ? <AskQuestionBox box={box} name={a.name} onChange={onBox} seen={Boolean(a.page?.answer)} /> : null}
               <div className="sb-foot">
                  <button
                     aria-label={`Put back to waiting: ${a.name}`}
                     className="bento-btn sb-act"
                     data-testid="sort-back"
                     onClick={() => onMove('wait')}
                     type="button"
                  >
                     <Undo2 aria-hidden="true" /> Put back
                  </button>
                  {more}
               </div>
               {details}
            </>
         )}
      </li>
   );
}

function SummaryList({
   title,
   tone,
   about,
   moves,
   faces,
   results,
   sending,
   boxes,
   onBox
}: {
   title: string;
   tone: 'good' | 'bad' | 'warn';
   about: string;
   moves: Array<Pick<SortMove, 'userId' | 'name' | 'side' | 'reason' | 'ask'>>;
   faces: Record<string, AdminCallFace>;
   results: Record<string, SortResult>;
   sending: boolean;
   /** Before Confirm: their questions, still to be changed. */
   boxes?: AskBoxes;
   onBox?: (userId: string, box: AskBox) => void;
}) {
   if (!moves.length) return null;
   return (
      <section className="bento-box sb-sum" data-tone="white">
         <h3 className="sb-sum-title">
            <BentoState tone={tone}>
               {title} <span className="sb-count">{moves.length}</span>
            </BentoState>
         </h3>
         <p className="mt-1">{about}</p>
         <ul className="sb-sum-list">
            {moves.map((m) => {
               const result = results[m.userId];
               return (
                  <li className="sb-sum-row" data-failed={result && !result.ok ? '' : undefined} data-testid="sort-outcome" key={m.userId}>
                     <BentoPhoto className="sb-sum-face" face={faces[m.userId]} name={m.name} />
                     <div className="min-w-0 flex-1">
                        <p className="sb-sum-name">{m.name}</p>
                        {m.side === 'no' ? (
                           <p className="bento-dim break-words">{m.reason ? `Reason: ${m.reason}` : 'No reason given'}</p>
                        ) : null}
                        {m.side === 'ask' && !boxes ? (
                           <p className="bento-dim break-words">{m.ask?.en ?? 'The same question again'}</p>
                        ) : null}
                        {result ? (
                           <BentoState className="sb-outcome" tone={!result.ok ? 'bad' : result.warn ? 'warn' : 'good'}>
                              {result.ok ? result.text : `Not done. ${result.text}`}
                           </BentoState>
                        ) : sending ? (
                           <BentoState className="sb-outcome" tone="plain">
                              Sending…
                           </BentoState>
                        ) : null}
                     </div>
                     {m.side === 'ask' && boxes && onBox ? (
                        <AskQuestionBox box={boxes[m.userId]} name={m.name} onChange={(box) => onBox(m.userId, box)} short />
                     ) : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}

export default function SortBoard({ people, faces, clean = NOBODY, notSeen = ALL_SEEN, onConfirm, onDraft, onDone }: Props) {
   const [sides, setSides] = useState<Sides>({});
   const [reasons, setReasons] = useState<Reasons>({});
   const [boxes, setBoxes] = useState<AskBoxes>({});
   const [opened, setOpened] = useState<Record<string, boolean>>({});
   const [tab, setTab] = useState<Side>('wait');
   const [wide, setWide] = useState(false);
   const [phase, setPhase] = useState<Phase>('sort');
   const [sent, setSent] = useState<SortMove[]>([]);
   const [results, setResults] = useState<Record<string, SortResult>>({});
   const [trouble, setTrouble] = useState<string | null>(null);
   const [said, setSaid] = useState('');
   const [landed, setLanded] = useState<{ side: Side; n: number } | null>(null);
   const root = useRef<HTMLDivElement | null>(null);
   const dialog = useRef<HTMLDialogElement | null>(null);
   const sending = useRef(false);
   const openedAt = useRef(0);
   const focusNext = useRef<string | null>(null);

   // Sides and reasons are kept by person, so a reload of the list (or new pictures) loses nothing but people who left.
   const lists = useMemo(() => {
      const by: Record<Side, Applicant[]> = { no: [], wait: [], ask: [], yes: [] };
      for (const a of people) by[canSort(a) ? sideOf(sides, a.userId) : 'wait'].push(a);
      return by;
   }, [people, sides]);
   const moves = useMemo(() => movesOf(people, sides, reasons, boxes, clean), [people, sides, reasons, boxes, clean]);
   const loanN = lists.yes.filter((a) => clean.has(a.userId)).length;
   const callN = lists.yes.length - loanN;
   const blind = lists.yes.filter((a) => !clean.has(a.userId) && notSeen.has(a.userId)).map((a) => a.name);
   const maySkip = useMaySkipSpending(blind.length > 0);
   const anyLoan = people.some((a) => canSort(a) && clean.has(a.userId));
   const writing = lists.ask.filter((a) => (boxes[a.userId]?.state ?? 'writing') === 'writing').length;
   const cannot = lists.ask.length - writing - lists.ask.filter((a) => canAsk(boxes[a.userId])).length;
   const setBox = useCallback((id: string, box: AskBox) => setBoxes((old) => ({ ...old, [id]: box })), []);
   const draftFor = useCallback(
      (id: string, screenId: string) =>
         void onDraft(screenId)
            .catch(() => null)
            .then((draft) => setBoxes((old) => ({ ...old, [id]: mergeBox(old[id], boxOf(draft)) }))),
      [onDraft]
   );
   const nameOf = useCallback((id: string) => people.find((a) => a.userId === id)?.name ?? 'This person', [people]);

   useLayoutEffect(() => {
      const el = root.current;
      if (!el) return;
      const measure = () => setWide(el.clientWidth >= WIDE_PX);
      measure();
      const watch = new ResizeObserver(measure);
      watch.observe(el);
      return () => watch.disconnect();
   }, []);

   const move = useCallback(
      (id: string, from: Side, to: Side, byButton: boolean) => {
         if (from === to) return;
         if (byButton)
            focusNext.current =
               neighbour(
                  lists[from].map((a) => a.userId),
                  id
               ) ?? `side:${from}`;
         setSides((old) => {
            const next = { ...old };
            if (to === 'wait') delete next[id];
            else next[id] = to;
            return next;
         });
         // The question is written while they sort. One that was written or typed before is kept.
         const screenId = people.find((a) => a.userId === id)?.screenId;
         if (to === 'ask' && screenId && !canAsk(boxes[id]) && boxes[id]?.state !== 'writing') {
            setBox(id, { state: 'writing' });
            draftFor(id, screenId);
         }
         const n = lists[to].length + 1;
         setLanded((old) => ({ side: to, n: (old?.n ?? 0) + 1 }));
         setSaid(
            to === 'wait'
               ? `${nameOf(id)} is back in Waiting.`
               : `${nameOf(id)} moved to ${sideName(to, anyLoan)}. ${n} in ${sideName(to, anyLoan)}.`
         );
      },
      [lists, nameOf, people, boxes, setBox, draftFor, anyLoan]
   );

   // A name moved by a button leaves its list: the keyboard goes on with the next name there.
   useEffect(() => {
      const next = focusNext.current;
      if (!next) return;
      focusNext.current = null;
      const el = next.startsWith('side:')
         ? root.current?.querySelector<HTMLElement>(`[data-area="${next.slice(5)}"] h2`)
         : root.current?.querySelector<HTMLElement>(`[data-person="${CSS.escape(next)}"] .sb-act`);
      el?.focus({ preventScroll: wide });
   }, [sides, wide]);

   const { drag, ghostRef, start, wasDrag } = useSortDrag({
      root,
      onDrop: (id, from, to) => move(id, from, to, false),
      onPutDown: (id) => setSaid(`${nameOf(id)} was not moved.`)
   });
   const dragged = drag ? people.find((a) => a.userId === drag.id) : undefined;

   const toggle = (id: string, isOpen: boolean) => {
      if (wasDrag()) return;
      setOpened((old) => ({ ...old, [id]: !isOpen }));
   };

   const setReason = (ids: string[], reason: string | null) => {
      setReasons((old) => {
         const next = { ...old };
         for (const id of ids) {
            if (reason) next[id] = reason;
            else delete next[id];
         }
         return next;
      });
      if (ids.length > 1) setSaid(`Reason set for ${peopleWord(ids.length)}: ${reason}.`);
   };

   // One reason for many: first for those who have none, and when all have one, for all.
   const noIds = lists.no.map((a) => a.userId);
   const noReasonIds = noIds.filter((id) => !reasons[id]);
   const forAllIds = noReasonIds.length ? noReasonIds : noIds;
   const forAllLabel =
      noReasonIds.length === noIds.length
         ? `One reason for all ${noIds.length}`
         : noReasonIds.length
           ? `One reason for the ${noReasonIds.length} without one`
           : `Change the reason for all ${noIds.length}`;
   const forAll =
      noIds.length > 1 ? (
         <div className="sb-forall">
            <ReasonPicker
               closed={forAllLabel}
               key={forAllIds.join()}
               label={forAllLabel}
               onPick={(reason) => reason && setReason(forAllIds, reason)}
               value={null}
            />
         </div>
      ) : null;

   // A question that arrives while the summary is open gets the same moment to be read, and so does a yes that turns into
   // one for a loan.
   useEffect(() => {
      if (!writing) openedAt.current = Date.now();
   }, [writing, loanN]);
   const openReview = () => {
      if (!moves.length && !lists.ask.length) return;
      setTrouble(null);
      openedAt.current = Date.now();
      setPhase('review');
   };
   const backToBoard = () => {
      if (sending.current) return;
      setPhase('sort');
   };
   const finish = () => {
      // People whose move went through leave the board; the others keep their side for another try.
      setSides((old) => Object.fromEntries(Object.entries(old).filter(([id]) => !results[id]?.ok)));
      setBoxes((old) => Object.fromEntries(Object.entries(old).filter(([id]) => !results[id]?.ok)));
      // A question that did not go out: something changed for them, so look at them again. Typed words are kept.
      for (const m of sent) if (m.side === 'ask' && !results[m.userId]?.ok) draftFor(m.userId, m.screenId);
      setResults({});
      setSent([]);
      setTrouble(null);
      setTab('wait');
      setPhase('sort');
      onDone();
   };

   const confirm = async () => {
      // The lock is a ref: a second tap arrives before the screen has drawn the button as off.
      if (sending.current || writing || !moves.length || Date.now() - openedAt.current < READ_FIRST_MS) return;
      sending.current = true;
      const batch = moves;
      const got: Record<string, SortResult> = {};
      setSent(batch);
      setResults({});
      setTrouble(null);
      setPhase('sending');
      try {
         const all = await onConfirm(batch, (r) => {
            got[r.userId] = r;
            setResults((old) => ({ ...old, [r.userId]: r }));
         });
         for (const r of all) got[r.userId] = r;
         setResults(settle(batch, got, 'No answer came back. Open the person and check.'));
         setPhase('done');
      } catch (error: unknown) {
         const text = error instanceof Error && error.message ? error.message : 'That did not work. Nothing was sent.';
         setTrouble(text);
         if (Object.keys(got).length) {
            // Some went out before it broke: those stay as they came back, the rest are shown as not sent.
            setResults(settle(batch, got, 'Not sent.'));
            setPhase('done');
         } else {
            setPhase('review');
         }
      } finally {
         sending.current = false;
      }
   };

   useEffect(() => {
      const el = dialog.current;
      if (!el) return;
      if (phase !== 'sort' && !el.open) el.showModal();
      if (phase === 'sort' && el.open) el.close();
   }, [phase]);

   const shown = phase === 'review' ? moves : sent;
   const asked =
      phase === 'review'
         ? lists.ask.map((a) => ({ userId: a.userId, name: a.name, side: 'ask' as const, reason: null }))
         : sent.filter((m) => m.side === 'ask');
   const askN = moves.filter((m) => m.side === 'ask').length;
   const done = Object.values(results);
   const failed = done.filter((r) => !r.ok).length;
   const went = done.length - failed;

   const bins = (
      <div aria-label="Lists" className="sb-bins" role="group">
         {SIDE_ORDER.map((side) => {
            const Icon = ICON[side];
            return (
               <button
                  aria-label={`${sideName(side, anyLoan)}: ${peopleWord(lists[side].length)}. Show this list`}
                  aria-pressed={tab === side}
                  className="sb-bin"
                  data-drop={wide ? undefined : side}
                  data-from={drag?.from === side ? '' : undefined}
                  data-over={drag?.over === side ? '' : undefined}
                  data-side={side}
                  data-testid={`sort-tab-${side}`}
                  key={side}
                  onClick={() => setTab(side)}
                  type="button"
               >
                  <Icon aria-hidden="true" className="sb-bin-icon" />
                  <span className="sb-bin-name">{drag && drag.from === side ? 'From here' : sideName(side, anyLoan)}</span>
                  <span
                     className="sb-count"
                     data-pop={landed?.side === side ? landed.n : undefined}
                     key={landed?.side === side ? landed.n : 0}
                  >
                     {lists[side].length}
                  </span>
               </button>
            );
         })}
      </div>
   );

   const area = (side: Side): ReactNode => {
      const Icon = ICON[side];
      const list = lists[side];
      return (
         <section
            aria-labelledby={`sb-title-${side}`}
            className="bento-tray sb-area"
            data-area={side}
            data-drop={wide ? side : undefined}
            data-from={drag?.from === side ? '' : undefined}
            data-over={wide && drag?.over === side ? '' : undefined}
            data-shown={wide || tab === side ? '' : undefined}
            data-side={side}
            data-testid={TEST_ID[side]}
            key={side}
         >
            <header className="sb-area-head">
               <h2 id={`sb-title-${side}`} tabIndex={-1}>
                  <Icon aria-hidden="true" className="sb-area-icon" />
                  {sideName(side, anyLoan)} <span className="sb-count">{list.length}</span>
               </h2>
               <p className="bento-dim">
                  {side === 'yes' && anyLoan
                     ? 'They get a message to book their call. People with everything in and nothing odd can borrow now, no call.'
                     : SIDE_ABOUT[side]}
               </p>
            </header>
            {side === 'no' ? forAll : null}
            {list.length ? (
               <ol className="sb-list">
                  {list.map((a) => {
                     const isOpen = opened[a.userId] ?? (wide && side === 'wait');
                     return (
                        <Person
                           a={a}
                           face={faces[a.userId]}
                           key={a.userId}
                           loan={clean.has(a.userId)}
                           notSeen={notSeen.get(a.userId)}
                           lifted={drag?.id === a.userId}
                           box={boxes[a.userId]}
                           onBox={(box) => setBox(a.userId, box)}
                           onMove={(to) => move(a.userId, side, to, true)}
                           onPress={(e) => start(e, a.userId, side)}
                           onReason={(reason) => setReason([a.userId], reason)}
                           onToggle={() => toggle(a.userId, isOpen)}
                           open={isOpen}
                           reason={reasons[a.userId] ?? null}
                           side={side}
                        />
                     );
                  })}
               </ol>
            ) : (
               <p className="sb-empty">{people.length ? EMPTY[side] : 'Nobody is waiting for a yes or no.'}</p>
            )}
         </section>
      );
   };

   return (
      <div className="bento sb" data-dragging={drag ? '' : undefined} data-testid="sort-board" data-wide={wide ? '' : undefined} ref={root}>
         <p className="sb-how">
            Press and hold a name, then drag it to <b>Reject</b>, <b>Ask them</b> or <b>{sideName('yes', anyLoan)}</b>. The buttons do the
            same. Nothing is sent until you confirm.
         </p>
         <p aria-live="polite" className="sr-only" data-testid="sort-said" role="status">
            {said}
         </p>

         <div className="sb-areas">
            {area('no')}
            {area('wait')}
            {/* Wide: these two share the right column. On a phone every list stands alone. */}
            <div className="sb-side">
               {area('ask')}
               {area('yes')}
            </div>
         </div>

         <div className="sb-dock">
            {bins}
            <div className="sb-dock-go">
               <p className="sb-dock-line">
                  {moves.length || lists.ask.length
                     ? `${loanN ? `${loanN} to approve for loan, ` : ''}${callN} to approve for call, ${lists.ask.length} to ask, ${lists.no.length} to reject, ${lists.wait.length} still waiting.`
                     : 'Nobody is moved yet.'}
               </p>
               <button
                  className="bento-btn sb-review"
                  data-kind="go"
                  data-testid="sort-review"
                  disabled={!moves.length && !lists.ask.length}
                  onClick={openReview}
                  type="button"
               >
                  Check and confirm{moves.length + writing ? ` (${moves.length + writing})` : ''}
               </button>
            </div>
         </div>

         <dialog
            aria-labelledby="sb-dialog-title"
            className="bento sb-dialog"
            data-testid="sort-summary"
            onCancel={(e) => {
               // Esc: back out of the summary; never out of a send that is running.
               e.preventDefault();
               if (phase === 'review') backToBoard();
               else if (phase === 'done') finish();
            }}
            onClose={() => {
               // A browser may close it anyway (a second Esc, Android's back): never leave the board open under a send.
               if (phase === 'sending') dialog.current?.showModal();
               else if (phase === 'review') backToBoard();
               else if (phase === 'done') finish();
            }}
            ref={dialog}
         >
            {phase === 'sort' ? null : (
               <div className="sb-dialog-in">
                  <h2 id="sb-dialog-title">
                     {phase === 'review'
                        ? 'Check before you confirm'
                        : phase === 'sending'
                          ? `Sending ${done.length} of ${sent.length}…`
                          : failed
                            ? `${went} done, ${failed} not done`
                            : 'All done'}
                  </h2>
                  {phase === 'review' ? <p className="mt-2">Nothing is sent yet. This is what Confirm will do.</p> : null}
                  {phase === 'done' && failed ? (
                     <BentoState className="mt-2" tone="bad">
                        {peopleWord(failed)} did not go through. The red lines say why.
                     </BentoState>
                  ) : null}
                  {trouble ? (
                     <p className="sb-trouble" role="alert">
                        <BentoState tone="bad">{trouble}</BentoState>
                        {phase === 'review' ? <span className="mt-1 block">Nothing was sent. Your lists are as you left them.</span> : null}
                     </p>
                  ) : null}
                  <div aria-live="polite" className="sb-sums">
                     <SummaryList
                        about={LOAN_MEANS}
                        faces={faces}
                        moves={shown.filter((m) => m.loan)}
                        results={results}
                        sending={phase === 'sending'}
                        title="Approve for loan"
                        tone="good"
                     />
                     <SummaryList
                        about={YES_MEANS}
                        faces={faces}
                        moves={shown.filter((m) => m.side === 'yes' && !m.loan)}
                        results={results}
                        sending={phase === 'sending'}
                        title="Approve for call"
                        tone="good"
                     />
                     <SummaryList
                        about={ASK_MEANS}
                        faces={faces}
                        moves={asked}
                        boxes={phase === 'review' ? boxes : undefined}
                        onBox={setBox}
                        results={results}
                        sending={phase === 'sending'}
                        title="Ask them"
                        tone="warn"
                     />
                     <SummaryList
                        about={NO_MEANS}
                        faces={faces}
                        moves={shown.filter((m) => m.side === 'no')}
                        results={results}
                        sending={phase === 'sending'}
                        title="Reject"
                        tone="bad"
                     />
                  </div>
                  {phase === 'review' ? (
                     <>
                        {blind.length ? <BentoState tone="bad">{notSeenWarning(blind, maySkip)}</BentoState> : null}
                        {noReasonIds.length ? (
                           <div className="bento-box sb-sum" data-tone="butter">
                              <p>
                                 <b>{peopleWord(noReasonIds.length)}</b> in Reject {noReasonIds.length === 1 ? 'has' : 'have'} no reason.
                                 You can still confirm. A reason teaches the AI.
                              </p>
                              <ReasonPicker
                                 closed={noReasonIds.length === 1 ? 'Pick a reason' : `Pick one reason for all ${noReasonIds.length}`}
                                 key={noReasonIds.join()}
                                 label="One reason for those without one"
                                 onPick={(reason) => reason && setReason(noReasonIds, reason)}
                                 value={null}
                              />
                           </div>
                        ) : null}
                        {cannot ? (
                           <BentoState tone="warn">
                              {peopleWord(cannot)} in Ask them will not be asked now. {cannot === 1 ? 'They stay' : 'They all stay'}{' '}
                              waiting.
                           </BentoState>
                        ) : null}
                        <p className="bento-dim">
                           {lists.wait.length
                              ? `${peopleWord(lists.wait.length)} not moved: ${lists.wait.length === 1 ? 'stays' : 'stay'} waiting.`
                              : 'Nobody is left waiting.'}
                        </p>
                     </>
                  ) : null}
                  <div className="sb-dialog-foot">
                     {phase === 'review' ? (
                        <>
                           <button className="bento-btn" data-testid="sort-cancel" onClick={backToBoard} type="button">
                              Go back
                           </button>
                           <button
                              className="bento-btn sb-confirm"
                              data-kind="go"
                              data-testid="sort-confirm"
                              disabled={writing > 0 || !moves.length}
                              onClick={() => void confirm()}
                              type="button"
                           >
                              {writing
                                 ? `Writing ${writing === 1 ? 'the question' : `${writing} questions`}…`
                                 : !moves.length
                                   ? 'Nothing to send'
                                   : `Confirm: ${[
                                        loanN ? `approve ${loanN} for loan` : null,
                                        callN ? `${loanN ? '' : 'approve '}${callN} for call` : null,
                                        askN ? `ask ${askN}` : null,
                                        lists.no.length ? `reject ${lists.no.length}` : null
                                     ]
                                        .filter(Boolean)
                                        .join(', ')}`}
                           </button>
                        </>
                     ) : phase === 'sending' ? (
                        <p className="bento-dim" role="status">
                           Keep this page open until everyone has a line.
                        </p>
                     ) : (
                        <button className="bento-btn sb-confirm" data-kind="ink" data-testid="sort-close" onClick={finish} type="button">
                           Close
                        </button>
                     )}
                  </div>
               </div>
            )}
         </dialog>

         {drag && dragged
            ? createPortal(
                 <div className="bento sb-ghost-layer">
                    <div className="sb-ghost" data-over={drag.over && drag.over !== drag.from ? drag.over : undefined} ref={ghostRef}>
                       <BentoPhoto className="sb-ghost-face" face={faces[dragged.userId]} name={dragged.name} />
                       <span className="min-w-0">
                          <span className="sb-ghost-name">{dragged.name}</span>
                          <span className="sb-ghost-to">
                             {drag.over && drag.over !== drag.from
                                ? `Let go: ${sideName(drag.over, anyLoan)}`
                                : wide
                                  ? 'Drag to a side'
                                  : 'Drag down to a side'}
                          </span>
                       </span>
                    </div>
                 </div>,
                 document.body
              )
            : null}
      </div>
   );
}
