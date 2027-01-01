import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { Circle, CircleCheck, TriangleAlert } from 'lucide-react';

import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import type { EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { type AlsoRow, buildEvidenceCard, dayMonth, type EvidenceKey, type EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { FamilyBlock } from '@/app/admin/scorecard/FamilyBlock';
import { familyQuestions } from '@/app/admin/scorecard/familyView';
import { FoldBox, FoldLink } from '@/app/admin/scorecard/FoldBox';
import { MoneyGoesBlock } from '@/app/admin/scorecard/MoneyGoesBlock';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import { noteAbout, notesForRow, type TeamPaperNote } from '@/app/admin/scorecard/paperNotes';
import { PayslipSplit } from '@/app/admin/scorecard/PayslipSplit';
import { type Scorecard, WEAK_MUST_TITLE, weakMustText } from '@/app/admin/scorecard/scorecardModel';
import { type Look, STATE_LOOK } from '@/app/admin/scorecard/stateLook';
import { StatGroup } from '@/app/admin/scorecard/StatTiles';
import { mayHavePaper, PAPER_WINDOW_ID, type RowPapers } from '@/app/admin/scorecard/useRowPapers';
import { WhoseBettingBlock } from '@/app/admin/scorecard/WhoseBettingBlock';
import { PaperInline } from '@/app/admin/user/files/PaperInline';
import type { LandedPay } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { DossierUser, LoanOutcome } from '@/app/admin/user/userDossierModel';
import type { WhoAnswer } from '@/lib/moneyGoes/whoIsThis';

import { whoseTitle } from '../../../../supabase/functions/_shared/betWhose';

// The evidence card: is each thing covered, and how good is it. Drawn from evidenceRows.ts; display only. Each row is a box
// (tiles.css) and its colour means one thing: butter, something to ask (two figures we hold do not agree, or nothing is left);
// blush, betting was found;
// rice, we hold something. A gap has no colour, and one we never asked about says so. The picture says what the row is
// about, the pill at the right how it stands.

const ART: Record<EvidenceKey, BentoIconName> = {
   payslip: 'payslip',
   history: 'history',
   landing: 'landing',
   route: 'bank',
   payday: 'payday',
   bills: 'home',
   gambling: 'dice',
   family: 'family',
   left: 'piggy'
};
const ALSO_LOOK: Record<AlsoRow['state'], Look & { word: string }> = {
   good: { Icon: CircleCheck, tone: 'good', box: 'rice', word: 'fine' },
   look: { Icon: TriangleAlert, tone: 'warn', box: 'butter', word: 'look at this' },
   none: { Icon: Circle, box: 'white', word: 'not proven' }
};
const ALSO_ART: Partial<Record<AlsoRow['key'], BentoIconName>> = {
   job: 'job',
   identity: 'idcard',
   accounts: 'link',
   fraud: 'flag',
   repays: 'medal'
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
         <span className="ev-dim">
            Their note{about ? ` on the ${noteAbout(n)}` : ''}
            {dayMonth(n.at) ? `, ${dayMonth(n.at)}` : ''}:
         </span>{' '}
         “{n.note}”
      </p>
   );
}

/** Long enough for the wider layout to be drawn. */
const INTO_VIEW_MS = 80;
/** Brings a row to the top of what scrolls once its papers are open. The page gives the card more room at that moment and
 *  the rows are laid out again, so it waits until they are. */
function useIntoView(row: RefObject<HTMLElement | null>, on: boolean) {
   useEffect(() => {
      if (!on) return undefined;
      const timer = window.setTimeout(() => row.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), INTO_VIEW_MS);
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

type Places = { grid: string; label: string; links: string; word: string; text: string; rest: string };
/** Where the parts of a row go. Closed, a row is two lines: the text is under the label, or next to it when there is room.
 *  Opened it can be long, so the text has the whole width for itself: on the narrow card the links come after it, on the wide
 *  one the status moves up next to the label. */
function placesOf(narrow: boolean, open: boolean): Places {
   if (!narrow && open)
      return {
         grid: 'grid-cols-[2.375rem_auto_minmax(0,1fr)_auto]',
         label: 'col-start-2 row-start-1',
         word: 'col-start-3 row-start-1 ml-1.5',
         text: 'col-start-2 col-end-5 row-start-2 mt-0.5',
         links: 'col-start-4 row-start-1',
         rest: 'col-start-2 col-end-5 row-start-3'
      };
   if (!narrow)
      return {
         grid: 'grid-cols-[2.375rem_11.25rem_minmax(0,1fr)_auto] grid-rows-[auto_1fr]',
         label: 'col-start-2 row-start-1',
         word: 'col-start-2 row-start-2 mt-0.5',
         text: 'col-start-3 row-start-1 ml-3',
         links: 'col-start-4 row-start-1',
         rest: 'col-start-3 col-end-5 row-start-2 ml-3'
      };
   return {
      grid: 'grid-cols-[2.375rem_minmax(0,1fr)_auto_auto]',
      label: 'col-start-2 col-end-4 row-start-1',
      word: 'col-start-4 row-start-1',
      text: `col-start-2 row-start-2 mt-0.5 ${open ? 'col-end-5' : ''}`,
      links: `col-start-3 col-end-5 mt-0.5 ${open ? 'row-start-4' : 'row-start-2'}`,
      rest: 'col-start-2 col-end-5 row-start-3'
   };
}

/** `says` = words of the row's second fact that the details say again: open, they are read there only. */
type Detail = { label: string; body: ReactNode; says?: string };

function Row({
   r,
   narrow,
   detail,
   notes,
   papers
}: {
   r: EvidenceRow;
   narrow: boolean;
   detail?: Detail;
   notes?: TeamPaperNote[];
   papers?: RowPapers;
}) {
   const [open, setOpen] = useState(false);
   const id = useId();
   const { Icon, tone, box } = STATE_LOOK[r.state];
   const see = papers && mayHavePaper(r) ? papers : null;
   const paperOpen = see?.openRow === r.key;
   /** Its papers are in the window at the side: nothing opens under the row, and it stays as it is. */
   const inWindow = Boolean(see?.inWindow);
   const paperUnder = paperOpen && !inWindow;
   const panelId = useId();
   const li = useRef<HTMLLIElement>(null);
   const line = useRef<HTMLDivElement>(null);
   const cutOff = useCutOff(line, !open);
   // Amber and red lines are the reason to open the row: never cut.
   const warns = r.state === 'ask' || r.state === 'found';
   const more = open && detail?.says ? r.more?.replace(detail.says, '').replace(/^\. /, '') : r.more;
   // A row that is never cut keeps its second fact for the details: closed, it would say the same bill twice.
   const held = Boolean(r.whole && more && !warns);
   const about = detail?.label ?? (cutOff || held ? r.label : null);
   // On the narrow card every row is the same, so the links line up down the card: label and status, then text and links.
   const at = placesOf(narrow, open);
   const seeButton = useRef<HTMLButtonElement>(null);
   // Under the row the sums and the paper are read together, so the sums open with it. Next to the window she opens them herself.
   useEffect(() => {
      if (paperUnder) setOpen(true);
   }, [paperUnder]);
   useIntoView(li, paperUnder);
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
         className="ev-row scroll-mt-16"
         data-cell={r.key}
         data-paper-shown={paperOpen && inWindow ? '' : undefined}
         data-state={r.state}
         data-tone={box}
         ref={li}
      >
         <div className={`grid items-start gap-x-1 ${at.grid}`}>
            <span className="ev-pic col-start-1 row-span-2 row-start-1 mt-1">
               <BentoIcon name={ART[r.key]} size={28} />
            </span>
            <p className={`ev-label ${at.label}`}>
               <span data-part="label">{r.label}</span>
            </p>
            {see || about ? (
               <div className={`-my-0.5 flex justify-self-end gap-x-1 whitespace-nowrap ${at.links}`} data-part="links">
                  {see ? (
                     <FoldLink
                        aria-busy={see.opening === r.key || undefined}
                        aria-controls={paperOpen ? (inWindow ? PAPER_WINDOW_ID : panelId) : undefined}
                        aria-label={`${paperOpen ? 'Hide' : 'See'} the paper: ${r.label}`}
                        data-testid="see-paper"
                        // A press of a key has no clicks to count.
                        onClick={(e) => see.opening !== r.key && see.see(r, e.detail === 0)}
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
            <p className={`ev-state justify-self-start ${at.word}`} data-part="word" data-testid="evidence-word" data-tone={tone}>
               <Icon aria-hidden="true" strokeWidth={2.6} />
               {r.word}
            </p>
            {/* Closed: one line, cut with an ellipsis. Open: all of it. */}
            <div
               className={`min-w-0 break-words ${at.text} ${open || r.whole ? '' : 'line-clamp-1'}`}
               data-testid="evidence-line"
               ref={line}
               title={open ? undefined : [r.fact, warns ? null : r.more].filter(Boolean).join('. ')}
            >
               <span className={open ? 'block' : ''}>{r.fact}</span>
               {more && !warns && (open || !held) ? (
                  <span className={`ev-dim ${open ? 'mt-0.5 block' : ''}`}> {open ? more : `· ${more}`}</span>
               ) : null}
            </div>
            {(more && warns) || notes?.length || see?.say?.row === r.key ? (
               <div className={`min-w-0 break-words ${at.rest}`}>
                  {more && warns ? <p className="mt-0.5 font-semibold">{more}</p> : null}
                  {notes?.map((n) => (
                     <TheirNote key={n.paper} n={n} />
                  ))}
                  {see?.say?.row === r.key ? (
                     <p className="ev-dim mt-0.5" role="status">
                        {see.say.text}
                     </p>
                  ) : null}
               </div>
            ) : null}
         </div>
         {/* The whole width of the row's own box, on white: this belongs to that row. */}
         {detail && open ? (
            <div className="ev-in ev-open" id={id}>
               {detail.body}
            </div>
         ) : null}
         {see && paperUnder ? (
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
   { name: 'out', title: 'Where the money goes', keys: ['bills', 'gambling', 'family', 'left'] }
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
   papers,
   afterMoney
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
   /** Shows the papers behind a row, in a window or under it (useRowPapers.ts); left out, the rows have no such button. */
   papers?: RowPapers;
   /** Drawn under "Where the money goes", the block with the Gambling row. */
   afterMoney?: ReactNode;
}) {
   const view = buildEvidenceCard(card, checklist, user, landed, payslipInOtherName);
   const weak = weakMustText(view.weakMusts);
   // Notes about a paper no row is about.
   const loose = notesForRow(notes, null);
   const v = card.verdict && view.showVerdict ? VERDICT[card.verdict] : null;
   /** From a block of the pay box to the papers of the row it comes from; undefined = that row has none to show. */
   const paperOf = (key: EvidenceKey): (() => void) | undefined => {
      const from = view.rows.find((x) => x.key === key);
      return papers && from && mayHavePaper(from) ? () => papers.openRow !== key && papers.see(from) : undefined;
   };
   const detailOf = (r: EvidenceRow): Detail | undefined => {
      if (r.key === 'payslip' && (card.income?.payslip || card.income?.payslips.length))
         return {
            label: 'what is taken from the pay',
            body: <PayslipSplit household={card.household} income={card.income} narrow={narrow} />
         };
      if (r.key === 'gambling' && (card.goes || card.whoseBetting))
         return {
            label: card.whoseBetting ? 'whose betting, and where the money goes' : 'where the money goes',
            says: card.whoseBetting ? whoseTitle(card.whoseBetting.whose) : undefined,
            body: (
               <div className="space-y-3">
                  {card.whoseBetting ? (
                     <StatGroup name="whose" title="Whose betting it is">
                        <WhoseBettingBlock {...card.whoseBetting} />
                     </StatGroup>
                  ) : null}
                  {card.goes ? (
                     <StatGroup name="goes" title="Money out">
                        <MoneyGoesBlock goes={card.goes} narrow={narrow} said={said} />
                     </StatGroup>
                  ) : null}
               </div>
            )
         };
      if (r.key === 'family' && card.household)
         return {
            label: 'who they support',
            body: (
               <FamilyBlock
                  goes={card.goes}
                  household={card.household}
                  questions={familyQuestions(card.household, user?.loan_checkin)}
                  said={said}
               />
            )
         };
      if (r.key === 'left' && card.household)
         return {
            label: 'the sum',
            body: (
               <MoneyLeftBlock
                  household={card.household}
                  income={card.income}
                  man={user?.about_gender === 'male'}
                  narrow={narrow}
                  paperOf={paperOf}
               />
            )
         };
      return undefined;
   };
   return (
      <div data-testid="evidence-card">
         <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
               <h2 className="text-lg font-bold leading-tight text-white" data-testid="evidence-count">
                  <BentoIcon inline name="look" size={26} />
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
            <FoldBox className="mt-3" key={g.name} name={g.name} title={g.title}>
               <ul className="ev-rows">
                  {g.rows.map((r) => (
                     <Row detail={detailOf(r)} key={r.key} narrow={narrow} notes={notesForRow(notes, r.key)} papers={papers} r={r} />
                  ))}
               </ul>
            </FoldBox>
         ))}
         {afterMoney}
         {loose.length ? (
            <div className="mt-3 px-3">
               {loose.map((n) => (
                  <TheirNote about key={n.paper} n={n} />
               ))}
            </div>
         ) : null}
         <FoldBox className="mt-3" name="also" title="Also checked">
            <ul className="ev-rows">
               {view.also.map((a) => {
                  const { Icon, tone, box, word } = ALSO_LOOK[a.state];
                  return (
                     <li
                        className="ev-row flex items-start gap-2"
                        data-cell={a.key}
                        data-state={a.state}
                        data-thin=""
                        data-tone={box}
                        key={a.key}
                     >
                        <span className="ev-pic">
                           <BentoIcon name={ALSO_ART[a.key] ?? 'look'} size={22} />
                        </span>
                        <p className="min-w-0 flex-1 break-words">
                           <span className="ev-label">{a.label}</span> <span className="ev-dim">{a.fact}</span>
                           {a.key === 'repays' ? <LastFive last5={card.last5} /> : null}
                        </p>
                        <span className="ev-state" data-sign="" data-tone={tone}>
                           <Icon aria-label={word} role="img" strokeWidth={2.6} />
                        </span>
                     </li>
                  );
               })}
            </ul>
         </FoldBox>
      </div>
   );
}
