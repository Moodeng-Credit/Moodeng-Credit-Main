'use client';

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { ArrowLeft, RotateCw, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import { type AdminCallFace, forgetRequests, listRequestPipeline } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/requests.css';
import { useCallFaces } from '@/app/admin/CallFaces';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { PageIcon } from '@/app/admin/PageIcon';
import { errorMessage } from '@/app/admin/requestLook';
import RequestPanel from '@/app/admin/RequestPanel';
import {
   bkk,
   currentStep,
   type GroupKey,
   groupOf,
   groupRows,
   howLong,
   isStale,
   money,
   needsUsNow,
   type PipelineFacts,
   pipelineRow,
   type PipelineRow,
   type RowGroup,
   rowWords,
   STEP_LABELS
} from '@/app/admin/requestPipeline';
import { loanPeople } from '@/app/admin/rulesMap/mapPeople';
import RulesMap from '@/app/admin/rulesMap/RulesMap';

const TABS = [
   { key: 'open', label: 'Open', groups: ['us', 'borrower', 'reading', 'board'] },
   { key: 'us', label: 'Needs you', groups: ['us'] },
   { key: 'borrower', label: 'Waiting on them', groups: ['borrower'] },
   { key: 'board', label: 'On the board', groups: ['board'] },
   { key: 'closed', label: 'Closed', groups: ['blocked', 'funded', 'removed'] }
] as const satisfies ReadonlyArray<{ key: string; label: string; groups: readonly GroupKey[] }>;
type TabKey = (typeof TABS)[number]['key'];
const inTab = (tab: TabKey, r: PipelineRow) =>
   (TABS.find((t) => t.key === tab)?.groups as readonly GroupKey[] | undefined)?.includes(groupOf(r)) ?? false;

/** The list and the opened person stand side by side from this much room (not the window: the menu takes its part). */
const WIDE = 1120;

type Props = {
   /** For tests and the look check: skip the database. */
   facts?: PipelineFacts[];
   now?: number;
   /** Everything about a sent request (scorecard, files, review note, pay an Indonesian loan), on the whole page. */
   renderRequest?: (loanId: string) => ReactNode;
   /** Tell the page which sent request is open, so its buttons act on that one. */
   onOpenRequest?: (loanId: string) => void;
   /** Ask to remove a sent request. false = the page hasn't loaded it yet. */
   onRemoveRequest?: (loanId: string) => boolean;
   /** Goes up when something outside changed a request (Remove): read the list again. */
   version?: number;
   /** A request picked in the admin search: open it. */
   findRequestId?: string | null;
   /** The search is used up. here = false: it isn't in these lists (a test account), the page shows it in the full list. */
   onFindDone?: (loanId: string, here: boolean) => void;
   /** A person picked somewhere else (Home, the search, /admin/requests?user=…): open their request. */
   findUserId?: string | null;
   /** How many requests wait for us ("Needs you"), each time it is known. The menu and Home show the same number. */
   onNeedsYou?: (count: number) => void;
};

/**
 * Every loan request in motion (George, 2026-12-22: "i like bentos more ... i just need it to be easier to read").
 * The list, ours first and longest waiting on top; the person picked from it stands next to it, or on a phone in its
 * place with a way back. On a wide screen the first one is already open.
 */
export default function RequestPipelineSection({
   facts: given,
   now: givenNow,
   renderRequest,
   onOpenRequest,
   onRemoveRequest,
   version = 0,
   findRequestId,
   onFindDone,
   findUserId,
   onNeedsYou
}: Props) {
   const [facts, setFacts] = useState<PipelineFacts[]>(given ?? []);
   const [loading, setLoading] = useState(!given);
   const [error, setError] = useState<string | null>(null);
   const [tab, setTab] = useState<TabKey>('open');
   // `auto` = it opened by itself; on a narrow screen that one stays behind the list.
   // `gone` = the one a link or the search asked for is not on this page: then nobody opens by itself in their place.
   const [open, setOpen] = useState<{ id: string; auto: boolean; gone?: 'person' | 'search' } | null>(null);
   const [whole, setWhole] = useState(false);
   const [now, setNow] = useState(givenNow ?? Date.now());
   // What the last button did. Up here, not with the person: that one closes when it is done.
   const [notice, setNotice] = useState<string | null>(null);
   const [wide, setWide] = useState(false);
   const sectionRef = useRef<HTMLElement>(null);
   const noticeRef = useRef<HTMLParagraphElement>(null);
   const backRef = useRef<HTMLButtonElement>(null);
   const openedRef = useRef<HTMLDivElement>(null);
   const nameRef = useRef<HTMLHeadingElement>(null);

   const load = useCallback(async () => {
      if (given) return;
      setLoading(true);
      try {
         setFacts(await listRequestPipeline(7));
         setNow(Date.now());
         setError(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setLoading(false);
      }
   }, [given]);

   useEffect(() => {
      setWhole(false);
      void load();
   }, [load, version]);

   useLayoutEffect(() => {
      const el = sectionRef.current;
      if (!el) return undefined;
      const read = () => setWide(el.clientWidth >= WIDE);
      read();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const seen = new ResizeObserver(read);
      seen.observe(el);
      return () => seen.disconnect();
   }, [whole]);

   // The button that was pressed is gone with its panel: put the reader on the answer.
   useEffect(() => {
      if (notice) noticeRef.current?.focus();
   }, [notice]);

   // The whole-page view starts at its top, also when the panel was scrolled down.
   useEffect(() => {
      if (!whole) return;
      backRef.current?.focus({ preventScroll: true });
      backRef.current?.scrollIntoView({ block: 'start' });
   }, [whole]);

   const rows = useMemo(() => facts.map((f) => pipelineRow(f, now)), [facts, now]);
   const groups = useMemo(
      () =>
         groupRows(
            rows.filter((r) => inTab(tab, r)),
            now
         ),
      [rows, tab, now]
   );
   // Only someone on this list: a person who moved to another one closes here.
   const picked = open ? (groups.flatMap((g) => g.rows).find((r) => r.userId === open.id) ?? null) : null;
   const row = picked && (wide || !open?.auto) ? picked : null;
   const indonesian = facts.some((f) => f.user_id === row?.userId && f.market === 'ID');
   const faces = useCallFaces(groups.flatMap((g) => g.rows.map((r) => r.userId)));
   const mapPeople = useMemo(() => loanPeople(facts, rows), [rows, facts]);
   // Known counts only: a failed first read must not look like nobody is waiting.
   const loaded = rows.length > 0 || (!loading && !error);

   // The person a link asked for, until they are open or the reader picks someone else.
   const [params] = useSearchParams();
   const asked = findUserId ?? params.get('person');
   const askedPerson = useRef(asked);
   const lastAsked = useRef(asked);
   if (asked !== lastAsked.current) {
      lastAsked.current = asked;
      askedPerson.current = asked;
   }

   useEffect(() => {
      if (!findRequestId || loading || error) return;
      const hit = rows.find((r) => r.requestId === findRequestId);
      onFindDone?.(findRequestId, Boolean(hit));
      if (!hit) {
         setOpen((cur) => cur ?? { id: '', auto: false, gone: 'search' });
         return;
      }
      setTab(inTab('closed', hit) ? 'closed' : 'open');
      setWhole(false);
      askedPerson.current = null;
      setOpen({ id: hit.userId, auto: false });
   }, [findRequestId, loading, error, rows, onFindDone]);

   // A link to one person (?user= from Home, ?person= from Stuck people): their list, and them open. Not here:
   // the page says so, and keeps looking until the reader picks someone else (Refresh can bring them).
   useEffect(() => {
      const id = askedPerson.current;
      if (!id || loading || error) return;
      const hit = rows.find((r) => r.userId === id);
      if (!hit) {
         setOpen((cur) => cur ?? { id, auto: false, gone: 'person' });
         return;
      }
      askedPerson.current = null;
      setTab(inTab('closed', hit) ? 'closed' : 'open');
      setWhole(false);
      setOpen({ id, auto: false });
   }, [asked, loading, error, rows]);

   // The menu badge and Home count the same requests this page lists under "Needs you".
   const needsYou = useMemo(() => rows.filter((r) => needsUsNow(r, now)).length, [rows, now]);
   const tellNeedsYou = useRef(onNeedsYou);
   tellNeedsYou.current = onNeedsYou;
   useEffect(() => {
      if (loaded) tellNeedsYou.current?.(needsYou);
   }, [loaded, needsYou]);

   // Never an empty half of the screen: the first one, which is the one that waits for us the longest. It steps back for
   // someone the two effects above opened in this same pass: `open` here is still the one from before them.
   const firstId = groups[0]?.rows[0]?.userId;
   useEffect(() => {
      if (wide && !loading && !picked && firstId && !open?.gone) setOpen((cur) => (cur === open ? { id: firstId, auto: true } : cur));
   }, [wide, loading, picked, firstId, open]);

   // The page's own buttons act on the request that is on screen.
   const requestId = row?.requestId;
   const tellPage = useRef(onOpenRequest);
   tellPage.current = onOpenRequest;
   useEffect(() => {
      if (requestId) tellPage.current?.(requestId);
   }, [requestId]);

   // Picked by a person or the search, not by itself: show them from the top.
   useEffect(() => {
      const box = openedRef.current;
      if (!open || open.auto || !box) return;
      const { top } = box.getBoundingClientRect();
      const beside = (sectionRef.current?.clientWidth ?? 0) >= WIDE;
      if (!beside) nameRef.current?.focus({ preventScroll: true });
      if (!beside || top < 0 || top > window.innerHeight * 0.6) box.scrollIntoView({ block: 'start' });
   }, [open]);

   const select = (r: PipelineRow) => {
      askedPerson.current = null;
      setNotice(null);
      setOpen({ id: r.userId, auto: false });
   };
   /** Back to the card it was opened from. */
   const close = () => {
      const id = row?.userId;
      if (!wide) setOpen(null);
      requestAnimationFrame(() => {
         const card = document.getElementById(`request-${id}`);
         card?.focus({ preventScroll: true });
         card?.scrollIntoView({ block: wide ? 'nearest' : 'center' });
      });
   };
   const finished = async (message: string) => {
      // The menu and the other tabs hear it too, and this page takes the same new answer.
      homeWorkDone('requests');
      await load();
      setOpen(null);
      setNotice(message);
   };

   if (whole && row?.requestId && renderRequest) {
      return (
         <section>
            <div className="bento">
               <button ref={backRef} type="button" onClick={() => setWhole(false)} className="bento-btn bento-under-top">
                  <ArrowLeft aria-hidden className="size-5" strokeWidth={2.6} /> Back to requests
               </button>
               <h1 className="mb-4 mt-5 break-words">{row.name}</h1>
            </div>
            <div className="bento-tray bento-whole">{renderRequest(row.requestId)}</div>
         </section>
      );
   }

   return (
      <section ref={sectionRef} className="bento bento-requests" data-wide={wide ? '' : undefined}>
         {row && !wide ? (
            <button type="button" aria-label="Back to Loan requests" onClick={close} className="bento-back">
               <ArrowLeft aria-hidden className="size-6" strokeWidth={2.6} /> Loan requests
            </button>
         ) : null}
         <div hidden={Boolean(row) && !wide}>
            <RulesMap side="loan" people={mapPeople} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
               <h1>
                  <PageIcon tab="requests" />
                  Loan requests
               </h1>
               {given ? null : (
                  <>
                     <button
                        type="button"
                        disabled={loading}
                        onClick={() => {
                           forgetRequests();
                           void load();
                        }}
                        className="bento-link"
                     >
                        <RotateCw
                           aria-hidden
                           className={`size-[18px] ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`}
                           strokeWidth={2.4}
                        />
                        {loading ? 'Loading' : 'Refresh'}
                     </button>
                     {loaded && !error ? (
                        <span className="bento-dim">
                           Updated{' '}
                           {new Date(now).toLocaleTimeString('en-US', { timeZone: 'Asia/Bangkok', hour: 'numeric', minute: '2-digit' })}{' '}
                           Bangkok
                        </span>
                     ) : null}
                  </>
               )}
            </div>
            <div role="group" aria-label="Which requests" className="bento-chips">
               {TABS.map((t) => (
                  <button
                     key={t.key}
                     type="button"
                     aria-pressed={tab === t.key}
                     onClick={() => {
                        askedPerson.current = null;
                        setTab(t.key);
                        setOpen(null);
                     }}
                     className="bento-chip"
                  >
                     {t.label}
                     <b>{!loaded ? '–' : t.key === 'us' ? needsYou : rows.filter((r) => inTab(t.key, r)).length}</b>
                  </button>
               ))}
            </div>
         </div>

         {open?.gone === 'person' ? (
            <p role="status" className="bento-notice">
               <BentoState tone="good">That person has no request on this page right now.</BentoState>
            </p>
         ) : null}
         {notice ? (
            <p ref={noticeRef} role="status" tabIndex={-1} className="bento-notice">
               <BentoState tone="good">{notice}</BentoState>
               <button type="button" aria-label="Hide this message" onClick={() => setNotice(null)}>
                  <X aria-hidden className="size-5" />
               </button>
            </p>
         ) : null}
         {error ? (
            <p role="alert" className="bento-notice">
               <BentoState tone="bad">
                  {rows.length ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the requests.'} Tap Refresh to try again. ({error}
                  )
               </BentoState>
            </p>
         ) : null}
         {loading && !rows.length ? (
            <div aria-busy="true" aria-label="Loading requests" className="bento-tray bento-loading">
               {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="bento-wait h-[132px]" />
               ))}
            </div>
         ) : null}
         {loaded && !groups.length && !error ? (
            <div className="bento-tray">
               <p className="bento-box py-10 text-center">
                  {rows.length && tab === 'us'
                     ? 'Nothing needs you right now.'
                     : rows.length && tab !== 'open'
                       ? 'Nobody here right now.'
                       : 'No open requests. They show up here as soon as someone starts the form.'}
               </p>
            </div>
         ) : null}

         {groups.length ? (
            <div className="bento-cols">
               <List
                  groups={groups}
                  titles={tab === 'open' || tab === 'closed'}
                  shown={row}
                  wide={wide}
                  faces={faces}
                  now={now}
                  onSelect={select}
               />
               {row ? (
                  <div ref={openedRef} id="request-opened" className="bento-opened-side bento-under-top">
                     {wide && !notice && !error ? <img src="/admin/moodeng-hello.webp" alt="" className="bento-peek" /> : null}
                     <div className="bento-tray bento-opened-tray">
                        <RequestPanel
                           key={row.userId}
                           row={row}
                           trail={{ label: 'Loan requests', ids: groups.flatMap((g) => g.rows.map((r) => r.userId)) }}
                           face={faces[row.userId]}
                           now={now}
                           closed={inTab('closed', row)}
                           indonesian={indonesian}
                           nameRef={nameRef}
                           onClose={close}
                           onDone={finished}
                           onRemove={onRemoveRequest}
                           onWhole={renderRequest ? () => setWhole(true) : undefined}
                        />
                     </div>
                  </div>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

type ListProps = {
   groups: RowGroup[];
   /** The group names: not on a tab that is one group. */
   titles: boolean;
   shown: PipelineRow | null;
   wide: boolean;
   faces: Record<string, AdminCallFace>;
   now: number;
   onSelect: (r: PipelineRow) => void;
};

/** The people, in their groups. Next to an opened person it stays on screen and scrolls by itself, and points at them. */
function List({ groups, titles, shown, wide, faces, now, onSelect }: ListProps) {
   const side = useRef<HTMLDivElement>(null);
   const scroller = useRef<HTMLDivElement>(null);
   const [point, setPoint] = useState<number | null>(null);
   const [more, setMore] = useState(false);
   const id = wide ? shown?.userId : undefined;

   const place = useCallback(() => {
      const card = id ? document.getElementById(`request-${id}`)?.getBoundingClientRect() : null;
      const view = scroller.current?.getBoundingClientRect();
      const from = side.current?.getBoundingClientRect();
      const box = scroller.current;
      setMore(Boolean(box && box.scrollHeight - box.scrollTop - box.clientHeight > 12));
      const middle = card ? card.top + card.height / 2 : 0;
      setPoint(card && view && from && middle > view.top + 16 && middle < view.bottom - 16 ? middle - from.top : null);
   }, [id]);

   // Someone picked in the search can be further down the list.
   useLayoutEffect(() => {
      const card = id ? document.getElementById(`request-${id}`) : null;
      const box = scroller.current;
      if (card && box) {
         const c = card.getBoundingClientRect();
         const v = box.getBoundingClientRect();
         if (c.top < v.top) box.scrollTop -= v.top - c.top + 8;
         else if (c.bottom > v.bottom) box.scrollTop += c.bottom - v.bottom + 8;
      }
      place();
      if (typeof ResizeObserver === 'undefined' || !box?.firstElementChild) return undefined;
      const seen = new ResizeObserver(place);
      seen.observe(box);
      seen.observe(box.firstElementChild);
      return () => seen.disconnect();
   }, [id, groups, place]);

   return (
      <div ref={side} className="bento-list-side" hidden={Boolean(shown) && !wide}>
         <div className="bento-tray bento-list">
            <div ref={scroller} onScroll={place} data-more={wide && more ? '' : undefined} className="bento-list-scroll">
               <div>
                  {groups.map((g) => (
                     <div key={g.key} role="group" aria-label={g.title}>
                        {titles || g.key === 'us-older' ? (
                           <h2>
                              {g.title} <span>{g.rows.length}</span>
                           </h2>
                        ) : null}
                        {(titles || g.key === 'us-older') && g.hint ? <p className="bento-dim bento-list-hint">{g.hint}</p> : null}
                        <ul>
                           {g.rows.map((r) => (
                              <li key={r.userId}>
                                 <Card
                                    row={r}
                                    face={faces[r.userId]}
                                    now={now}
                                    shown={shown?.userId === r.userId}
                                    onSelect={() => onSelect(r)}
                                 />
                              </li>
                           ))}
                        </ul>
                     </div>
                  ))}
               </div>
            </div>
         </div>
         {point === null ? null : <span aria-hidden className="bento-point" style={{ top: point }} />}
      </div>
   );
}

/** The six steps as one small bar, and the name of the one it stands on. */
function StepBar({ row }: { row: PipelineRow }) {
   const step = currentStep(row);
   return (
      <span className="bento-steps">
         {row.steps.map((s) => (
            // Two can be stuck at once; the bar points at the one its name is about.
            <i key={s.key} data-state={s.state === 'now' && s !== step ? 'todo' : s.state} aria-hidden />
         ))}
         <span>{step ? STEP_LABELS[step.key] : row.stage === 'funded' ? 'Funded' : ''}</span>
      </span>
   );
}

type CardProps = { row: PipelineRow; face: AdminCallFace | undefined; now: number; shown: boolean; onSelect: () => void };

/** One person: who, how much, what it is stuck on, which step, and for how long. */
function Card({ row, face, now, shown, onSelect }: CardProps) {
   const closed = inTab('closed', row);
   const time = howLong(row.since, now);
   return (
      <button
         type="button"
         id={`request-${row.userId}`}
         aria-expanded={shown}
         aria-controls={shown ? 'request-opened' : undefined}
         onClick={onSelect}
         data-tone={groupOf(row) === 'us' ? 'butter' : undefined}
         className="bento-box bento-card"
      >
         <BentoPhoto face={face} name={row.name} className="bento-card-photo ph-no-capture" />
         <span className="bento-card-name">{row.name}</span>
         <span className="bento-num bento-card-amount">{money(row.amount)}</span>
         <span className="bento-card-words">{rowWords(row)}</span>
         <span className="bento-card-foot">
            <StepBar row={row} />
            <span
               data-late={!closed && isStale(row.since, now) ? '' : undefined}
               title={row.since ? `Since ${bkk(row.since)}, Bangkok` : undefined}
            >
               {!time ? '' : closed ? `${time} ago` : `Waiting ${time}`}
            </span>
         </span>
      </button>
   );
}
