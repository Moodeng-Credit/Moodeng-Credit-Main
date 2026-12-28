import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { Circle, CircleCheck, CircleDot, CircleHelp, Clock3, Minus, OctagonAlert, TriangleAlert } from 'lucide-react';

import type { EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { type AlsoRow, buildEvidenceCard, dayMonth, type EvidenceRow, type EvidenceState } from '@/app/admin/scorecard/evidenceRows';
import { FoldBox, FoldLink } from '@/app/admin/scorecard/FoldBox';
import { MoneyGoesBlock } from '@/app/admin/scorecard/MoneyGoesBlock';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import { noteAbout, notesForRow, type TeamPaperNote } from '@/app/admin/scorecard/paperNotes';
import { PayslipSplit } from '@/app/admin/scorecard/PayslipSplit';
import { type Scorecard, WEAK_MUST_TITLE, weakMustText } from '@/app/admin/scorecard/scorecardModel';
import { mayHavePaper, type RowPapers } from '@/app/admin/scorecard/useRowPapers';
import { WhoseBettingBlock } from '@/app/admin/scorecard/WhoseBettingBlock';
import { PaperInline } from '@/app/admin/user/files/PaperInline';
import type { LandedPay } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { DossierUser, LoanOutcome } from '@/app/admin/user/userDossierModel';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

// The evidence card: is each thing covered, and how good is it. Drawn from evidenceRows.ts; display only. Colour means
// one thing each: green, the papers show it; amber, two figures we hold do not agree, so ask; red, betting was found.
// A gap has no colour, and one we never asked about says so.

const LOOK: Record<EvidenceState, { Icon: typeof Circle; tone: string }> = {
   covered: { Icon: CircleCheck, tone: 'text-emerald-300' },
   partly: { Icon: CircleDot, tone: 'text-[#cfc6dd]' },
   ask: { Icon: TriangleAlert, tone: 'text-amber-300' },
   found: { Icon: OctagonAlert, tone: 'text-red-300' },
   missing: { Icon: Circle, tone: 'text-white' },
   not_asked: { Icon: CircleHelp, tone: 'text-[#a89bb8]' },
   waiting: { Icon: Clock3, tone: 'text-[#a89bb8]' },
   not_needed: { Icon: Minus, tone: 'text-[#a89bb8]' }
};
const ALSO_LOOK: Record<AlsoRow['state'], { Icon: typeof Circle; tone: string; word: string }> = {
   good: { Icon: CircleCheck, tone: 'text-emerald-300', word: 'fine' },
   look: { Icon: TriangleAlert, tone: 'text-amber-300', word: 'look at this' },
   none: { Icon: Circle, tone: 'text-[#a89bb8]', word: 'not proven' }
};
const VERDICT: Record<'go' | 'careful' | 'stop', { text: string; chip: string }> = {
   go: { text: 'Go', chip: 'bg-emerald-900/60 text-emerald-200' },
   careful: { text: 'Careful', chip: 'bg-amber-900/60 text-amber-200' },
   stop: { text: 'Stop', chip: 'bg-red-900/60 text-red-200' }
};
const OUTCOME: Record<LoanOutcome, { box: string; word: string }> = {
   on_time: { box: 'bg-emerald-500', word: 'on time' },
   late: { box: 'bg-red-500', word: 'late' },
   overdue: { box: 'bg-red-500', word: 'overdue' },
   open: { box: 'border-2 border-[#8c7fa3]', word: 'open' },
   refunded: { box: 'border border-dashed border-[#4a3a66]', word: 'refunded' },
   requested: { box: 'border border-dashed border-[#4a3a66]', word: 'requested' }
};

/** Their own words about a paper, on the day they wrote them. Never in a recording of the team's screen either. */
function TheirNote({ n, about }: { n: TeamPaperNote; about?: boolean }) {
   return (
      <p
         className="ph-no-capture mt-0.5 break-words text-[13px] leading-snug text-white"
         data-clarity-mask="true"
         data-testid="evidence-note"
      >
         <span className="text-[#a89bb8]">
            Their note{about ? ` on the ${noteAbout(n)}` : ''}
            {dayMonth(n.at) ? `, ${dayMonth(n.at)}` : ''}:
         </span>{' '}
         “{n.note}”
      </p>
   );
}

/** Long enough for the wider layout to be drawn. */
const INTO_VIEW_MS = 80;
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** Brings a row to the top of what scrolls once its papers are open. The page gives the card more room at that moment and
 *  the rows are laid out again, so it waits until they are. */
function useIntoView(row: RefObject<HTMLElement | null>, on: boolean) {
   useEffect(() => {
      if (!on) return undefined;
      const timer = window.setTimeout(
         () => row.current?.scrollIntoView?.({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }),
         INTO_VIEW_MS
      );
      return () => window.clearTimeout(timer);
   }, [on, row]);
}

/** Is the row's one line cut off? Measured while it is cut, so an opened row still knows it can be closed again. */
function useCutOff(line: RefObject<HTMLElement | null>, closed: boolean): boolean {
   const [cut, setCut] = useState(false);
   useLayoutEffect(() => {
      const el = line.current;
      if (!el || !closed) return undefined;
      const look = () => setCut(el.scrollHeight > el.clientHeight + 1);
      look();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver(look);
      ro.observe(el);
      return () => ro.disconnect();
   });
   return cut;
}

/** The row's columns: its sign, the label, and two on the right for the links and the status. */
const SIGN_PX = 24;
const GAP_PX = 4;
/** Do the label, the links and the status fit on one line? By the width each needs, not by whether it wrapped. */
function useOneLine(row: RefObject<HTMLElement | null>, narrow: boolean): boolean {
   const [fits, setFits] = useState(true);
   useLayoutEffect(() => {
      const el = row.current;
      const [label, links, word] = ['label', 'links', 'word'].map((k) => el?.querySelector<HTMLElement>(`[data-part="${k}"]`));
      if (!narrow || !el || !label || !links || !word) return undefined;
      const look = () => {
         label.style.whiteSpace = 'nowrap';
         const text = label.getBoundingClientRect().width;
         label.style.whiteSpace = '';
         setFits(SIGN_PX + text + GAP_PX + links.offsetWidth + GAP_PX + word.offsetWidth <= el.clientWidth);
      };
      look();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const ro = new ResizeObserver(look);
      ro.observe(el);
      return () => ro.disconnect();
   });
   return fits;
}

type Places = { grid: string; label: string; links: string; word: string; text: string; rest: string };
/** Where the parts of a row go. Closed, a row is two lines: the text is under the label, or next to it when there is room. */
function placesOf(narrow: boolean, oneLine: boolean, open: boolean): Places {
   if (!narrow)
      return {
         grid: 'grid-cols-[1.25rem_11.25rem_minmax(0,1fr)_auto] grid-rows-[auto_1fr]',
         label: 'col-start-2 row-start-1',
         word: 'col-start-2 row-start-2',
         // Opened it can be long: over both lines, so the status stays right under the label.
         text: `col-start-3 row-start-1 ml-3 ${open ? 'row-span-2' : ''}`,
         links: 'col-start-4 row-start-1',
         rest: `col-start-3 col-end-5 ml-3 ${open ? 'row-start-3' : 'row-start-2'}`
      };
   return {
      grid: 'grid-cols-[1.25rem_minmax(0,1fr)_auto_auto]',
      label: `col-start-2 row-start-1 ${oneLine ? '' : 'col-end-4'}`,
      word: 'col-start-4 row-start-1 whitespace-nowrap',
      text: `col-start-2 row-start-2 mt-0.5 ${oneLine ? 'col-end-5' : ''}`,
      links: oneLine ? 'col-start-3 row-start-1' : 'col-start-3 col-end-5 row-start-2 mt-0.5',
      rest: 'col-start-2 col-end-5 row-start-3'
   };
}

function Row({
   r,
   narrow,
   detail,
   notes,
   papers
}: {
   r: EvidenceRow;
   narrow: boolean;
   detail?: { label: string; body: ReactNode };
   notes?: TeamPaperNote[];
   papers?: RowPapers;
}) {
   const [open, setOpen] = useState(false);
   const id = useId();
   const { Icon, tone } = LOOK[r.state];
   const see = papers && mayHavePaper(r) ? papers : null;
   const paperOpen = see?.openRow === r.key;
   const panelId = useId();
   const li = useRef<HTMLLIElement>(null);
   const line = useRef<HTMLDivElement>(null);
   const cutOff = useCutOff(line, !open);
   // Amber and red lines are the reason to open the row: never cut.
   const warns = r.state === 'ask' || r.state === 'found';
   const about = detail?.label ?? (cutOff ? r.label : null);
   const parts = useRef<HTMLDivElement>(null);
   const at = placesOf(narrow, useOneLine(parts, narrow), open);
   const seeButton = useRef<HTMLButtonElement>(null);
   // The sums and the paper are read side by side, so the sums open with it.
   useEffect(() => {
      if (paperOpen) setOpen(true);
   }, [paperOpen]);
   useIntoView(li, paperOpen);
   // Put away with the button under the last page: that button is gone now, so back to the row and the one that opened it.
   const putAway = useRef(false);
   useEffect(() => {
      if (paperOpen || !putAway.current) return undefined;
      putAway.current = false;
      seeButton.current?.focus({ preventScroll: true });
      const show = () => li.current?.scrollIntoView?.({ block: 'nearest' });
      show();
      // And once more when the card has its old width back.
      const timer = window.setTimeout(show, INTO_VIEW_MS);
      return () => window.clearTimeout(timer);
   }, [paperOpen]);
   return (
      <li
         className="scroll-mt-16 border-t border-[#2a1453] py-2.5 first:border-t-0 last:pb-0"
         data-cell={r.key}
         data-state={r.state}
         ref={li}
      >
         <div className={`grid items-start gap-x-1 text-[13px] leading-snug ${at.grid}`} ref={parts}>
            <Icon aria-hidden="true" className={`col-start-1 row-start-1 mt-0.5 size-4 ${tone}`} />
            <p className={`text-sm font-bold leading-snug text-white ${at.label}`}>
               <span data-part="label">{r.label}</span>
            </p>
            {see || about ? (
               <div className={`-my-0.5 flex justify-self-end gap-x-1 whitespace-nowrap ${at.links}`} data-part="links">
                  {see ? (
                     <FoldLink
                        aria-busy={see.opening === r.key || undefined}
                        aria-controls={paperOpen ? panelId : undefined}
                        aria-label={`${paperOpen ? 'Hide' : 'See'} the paper: ${r.label}`}
                        data-testid="see-paper"
                        onClick={() => see.opening !== r.key && see.see(r)}
                        onFocus={() => see.warm?.()}
                        onPointerEnter={() => see.warm?.()}
                        open={paperOpen}
                        ref={seeButton}
                     >
                        {see.opening === r.key ? 'Opening…' : paperOpen ? 'Hide' : 'Paper'}
                     </FoldLink>
                  ) : null}
                  {about ? (
                     <FoldLink
                        aria-controls={detail && open ? id : undefined}
                        aria-label={`Details: ${about}`}
                        data-testid="row-details"
                        onClick={() => setOpen((v) => !v)}
                        open={open}
                     >
                        Details
                     </FoldLink>
                  ) : null}
               </div>
            ) : null}
            <p className={`justify-self-start font-semibold ${tone} ${at.word}`} data-part="word" data-testid="evidence-word">
               {r.word}
            </p>
            {/* Closed: one line, cut with an ellipsis. Open: all of it. */}
            <div
               className={`min-w-0 break-words text-white ${at.text} ${open ? '' : 'line-clamp-1'}`}
               data-testid="evidence-line"
               ref={line}
               title={open ? undefined : [r.fact, warns ? null : r.more].filter(Boolean).join('. ')}
            >
               <span className={open ? 'block' : ''}>{r.fact}</span>
               {r.more && !warns ? (
                  <span className={`text-[#a89bb8] ${open ? 'mt-0.5 block' : ''}`}> {open ? r.more : `· ${r.more}`}</span>
               ) : null}
            </div>
            {(r.more && warns) || notes?.length || see?.say?.row === r.key ? (
               <div className={`min-w-0 break-words ${at.rest}`}>
                  {r.more && warns ? <p className={`mt-0.5 ${tone}`}>{r.more}</p> : null}
                  {notes?.map((n) => (
                     <TheirNote key={n.paper} n={n} />
                  ))}
                  {see?.say?.row === r.key ? (
                     <p className="mt-0.5 text-[#a89bb8]" role="status">
                        {see.say.text}
                     </p>
                  ) : null}
               </div>
            ) : null}
         </div>
         {/* The whole width under the row, on a rail that starts at the row's own sign: this belongs to that row. */}
         {detail && open ? (
            <div className={`ml-[7px] mt-2 border-l-2 border-[#2a1453] ${narrow ? 'pl-2' : 'pl-3.5'}`} id={id}>
               {detail.body}
            </div>
         ) : null}
         {see && paperOpen ? (
            <PaperInline
               id={panelId}
               items={see.items}
               label={r.label}
               onBig={see.big}
               onClose={() => {
                  putAway.current = true;
                  see.close();
               }}
               quoted={see.quoted}
               urls={see.urls}
            />
         ) : null}
      </li>
   );
}

function LastFive({ last5 }: { last5: Scorecard['last5'] }) {
   if (!last5.some((l) => l.outcome)) return null;
   return (
      <span
         className="ml-2 inline-flex translate-y-0.5 gap-1"
         role="img"
         aria-label={`Last loans: ${last5.flatMap((l) => (l.outcome ? [OUTCOME[l.outcome].word] : [])).join(', ')}`}
      >
         {last5.map(({ key, outcome: o }) =>
            o ? <span className={`size-3.5 rounded-sm ${OUTCOME[o].box}`} data-outcome={o} key={key} title={OUTCOME[o].word} /> : null
         )}
      </span>
   );
}

const GROUPS = [
   { name: 'pay', title: 'Their pay', keys: ['payslip', 'history', 'landing', 'route', 'payday'] },
   { name: 'out', title: 'Where the money goes', keys: ['bills', 'gambling', 'left'] }
];
/** The rows in titled blocks, in the card's own order. A key no block names stays with the row above it. */
function groupRows(rows: EvidenceRow[]) {
   const blocks = GROUPS.map((g) => ({ ...g, rows: [] as EvidenceRow[] }));
   let at = blocks[0];
   for (const r of rows) {
      at = blocks.find((b) => b.keys.includes(r.key)) ?? at;
      at.rows.push(r);
   }
   return blocks.filter((b) => b.rows.length);
}

export function EvidenceCardBody({
   card,
   checklist,
   user,
   narrow = false,
   said,
   landed,
   payslipInOtherName = false,
   notes,
   papers
}: {
   card: Scorecard;
   checklist: EmmaChecklist | null;
   user: DossierUser | null | undefined;
   narrow?: boolean;
   /** What the borrower said each asked-about recipient is (moneyAsks.ts), by question key. */
   said?: ReadonlyMap<string, WhoAnswer>;
   /** Payslip pays found in their histories (landedPays). */
   landed?: LandedPay[];
   /** One of their payslips has somebody else's name on it (payslipNotTheirs). */
   payslipInOtherName?: boolean;
   /** What they wrote next to their papers on the loan form. */
   notes?: TeamPaperNote[];
   /** Shows the papers behind a row, under it (useRowPapers.ts); left out, the rows have no such button. */
   papers?: RowPapers;
}) {
   const view = buildEvidenceCard(card, checklist, user, landed, payslipInOtherName);
   const weak = weakMustText(view.weakMusts);
   // Notes about a paper no row is about.
   const loose = notesForRow(notes, null);
   const v = card.verdict && view.showVerdict ? VERDICT[card.verdict] : null;
   const detailOf = (r: EvidenceRow): { label: string; body: ReactNode } | undefined => {
      if (r.key === 'payslip' && (card.income?.payslip || card.income?.payslips.length))
         return {
            label: 'what is taken from the pay',
            body: <PayslipSplit household={card.household} income={card.income} narrow={narrow} />
         };
      if (r.key === 'gambling' && (card.goes || card.whoseBetting))
         return {
            label: card.whoseBetting ? 'whose betting, and where the money goes' : 'where the money goes',
            body: (
               <div className="space-y-2">
                  {card.whoseBetting ? (
                     <FoldBox className="[&>div]:mb-0" name="whose" title="Whose betting it is">
                        <WhoseBettingBlock {...card.whoseBetting} />
                     </FoldBox>
                  ) : null}
                  {card.goes ? (
                     // Its two columns go by the window's width, not the card's.
                     <FoldBox className={narrow ? '[&_ul]:!grid-cols-1' : ''} name="goes" title="Money out">
                        <MoneyGoesBlock goes={card.goes} said={said} />
                     </FoldBox>
                  ) : null}
               </div>
            )
         };
      if (r.key === 'left' && card.household)
         return { label: 'the sum', body: <MoneyLeftBlock household={card.household} narrow={narrow} /> };
      return undefined;
   };
   return (
      <div data-testid="evidence-card">
         <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
               <h2 className="text-lg font-bold leading-tight text-white" data-testid="evidence-count">
                  Evidence: {view.covered} of {view.total} covered
               </h2>
               {card.line ? <p className="mt-0.5 text-[13px] text-[#a89bb8]">{card.line}</p> : null}
               {card.who ? (
                  <p className="mt-0.5 text-[13px] text-[#a89bb8]" data-testid="scorecard-who" title="AI read of what they wrote or said">
                     {card.who}
                  </p>
               ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
               {v || card.nothingYet ? (
                  <span className="inline-flex items-center gap-1.5 text-[#a89bb8]">
                     Risk checks
                     <span
                        className={`rounded-md px-2 py-0.5 font-bold ${v ? v.chip : 'bg-[#2a1453] text-[#cfc6dd]'}`}
                        data-testid="scorecard-verdict"
                     >
                        {v ? v.text : 'Nothing yet'}
                     </span>
                  </span>
               ) : null}
               {weak ? (
                  <span
                     className="rounded-md bg-red-900/60 px-2 py-0.5 font-bold text-red-200"
                     data-testid="scorecard-weak-must"
                     title={WEAK_MUST_TITLE}
                  >
                     {weak}
                  </span>
               ) : null}
            </div>
         </div>
         {groupRows(view.rows).map((g) => (
            <FoldBox className="mt-3" key={g.name} name={g.name} title={g.title} tone="group">
               <ul>
                  {g.rows.map((r) => (
                     <Row detail={detailOf(r)} key={r.key} narrow={narrow} notes={notesForRow(notes, r.key)} papers={papers} r={r} />
                  ))}
               </ul>
            </FoldBox>
         ))}
         {loose.length ? (
            <div className="mt-3 px-3">
               {loose.map((n) => (
                  <TheirNote about key={n.paper} n={n} />
               ))}
            </div>
         ) : null}
         <FoldBox className="mt-3" name="also" title="Also checked" tone="group">
            <ul className="mt-1.5 space-y-1.5">
               {view.also.map((a) => {
                  const { Icon, tone, word } = ALSO_LOOK[a.state];
                  return (
                     <li className="flex items-start gap-2 text-[13px] leading-snug" data-cell={a.key} data-state={a.state} key={a.key}>
                        <Icon aria-label={word} className={`mt-px size-4 shrink-0 ${tone}`} role="img" />
                        <p className="min-w-0 break-words">
                           <span className="font-bold text-white">{a.label}</span> <span className="text-[#cfc6dd]">{a.fact}</span>
                           {a.key === 'repays' ? <LastFive last5={card.last5} /> : null}
                        </p>
                     </li>
                  );
               })}
            </ul>
         </FoldBox>
      </div>
   );
}
