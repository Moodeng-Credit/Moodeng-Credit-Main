'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDown, RotateCw, Search } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/stuck.css';
import { useCallFaces } from '@/app/admin/CallFaces';
import { bkk } from '@/app/admin/requestPipeline';
import { loadStuckPeople } from '@/app/admin/stuck/stuckApi';
import {
   leftOutRows,
   LIST_DAYS,
   rowLinks,
   type StuckFacts,
   type StuckRow,
   stuckRows,
   stuckView,
   tabCounts,
   type TabKey,
   TABS
} from '@/app/admin/stuck/stuckModel';
import { saveTrail } from '@/app/admin/trail/adminTrail';

// Approvals → Stuck people (/admin/stuck): everyone who started, is not finished and stopped in the last 7 days, the
// newest first: the step they stopped at, what stops them, whose move it is and since when. A tap on a person drops
// their details down under their row. Reading only: nothing here messages a borrower or decides anything.
// Links: ?list=them, ?step=book_call, ?person=<user id>.

/** How many people are drawn at once; the rest come with "Show more". */
const PAGE = 60;
const isTab = (v: string | null): v is TabKey => TABS.some((t) => t.key === v);
const errorWords = (e: unknown) => (e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? 'That did not work.'));

type Props = {
   /** For tests and the look check: skip the database. facts = null: the database does not have the list yet. */
   preview?: { facts: StuckFacts[] | null; now: number };
};

export default function StuckPeopleSection({ preview }: Props) {
   const [params, setParams] = useSearchParams();
   const [facts, setFacts] = useState<StuckFacts[]>(preview?.facts ?? []);
   const [off, setOff] = useState(preview ? preview.facts === null : false);
   const [loading, setLoading] = useState(!preview);
   const [error, setError] = useState<string | null>(null);
   const [now, setNow] = useState(preview?.now ?? Date.now());
   const [search, setSearch] = useState('');
   const [week, setWeek] = useState(false);
   const [limit, setLimit] = useState(PAGE);
   const [openId, setOpenId] = useState<string | null>(null);
   // Someone a link asked for who is not on the list: said once, above the list. old = they stopped over 7 days ago.
   const [gone, setGone] = useState<{ id: string; old: boolean; no: boolean } | null>(null);
   const asked = useRef(params.get('person'));

   const listParam = params.get('list');
   const tab: TabKey = isTab(listParam) ? listParam : 'us';
   const step = params.get('step');
   const pick = (next: { list?: TabKey; step?: string | null }) => {
      const list = next.list ?? tab;
      const nextStep = next.step === undefined ? step : next.step;
      setParams({ ...(list === 'us' ? {} : { list }), ...(nextStep ? { step: nextStep } : {}) }, { replace: true });
      setLimit(PAGE);
      setOpenId(null);
   };

   const load = useCallback(
      async (fresh: boolean) => {
         if (preview) return;
         setLoading(true);
         try {
            const got = await loadStuckPeople(fresh);
            if (got.on) {
               setFacts(got.facts);
               setNow(got.at);
            }
            setOff(!got.on);
            setError(null);
         } catch (err) {
            setError(errorWords(err));
         } finally {
            setLoading(false);
         }
      },
      [preview]
   );
   useEffect(() => {
      void load(false);
   }, [load]);

   const rows = useMemo(() => stuckRows(facts, now), [facts, now]);
   const leftOut = useMemo(() => leftOutRows(facts, now), [facts, now]);
   const counts = useMemo(() => tabCounts(rows), [rows]);
   const view = useMemo(
      () => stuckView(rows, { tab, stage: step, search, joinedDays: week ? 7 : null, now }),
      [rows, tab, step, search, week, now]
   );
   const loaded = !loading || rows.length > 0;

   // A link to one person (the team's Telegram posts): their list, their row open and on screen.
   useEffect(() => {
      const id = asked.current;
      if (!id || loading || error || off) return;
      asked.current = null;
      const hit = rows.find((r) => r.userId === id);
      if (!hit) {
         setGone({ id, old: facts.some((f) => f.user_id === id), no: leftOut.some((r) => r.userId === id) });
         setParams({}, { replace: true });
         return;
      }
      setParams(hit.list === 'us' ? {} : { list: hit.list === 'other' ? 'all' : hit.list }, { replace: true });
      setLimit(Number.MAX_SAFE_INTEGER);
      setOpenId(id);
      requestAnimationFrame(() => document.getElementById(`stuck-${id}`)?.scrollIntoView({ block: 'center' }));
   }, [facts, rows, leftOut, loading, error, off, setParams]);

   // Only the people drawn: the first page of the list.
   let room = limit;
   const groups = view.groups.map((g) => {
      const part = g.rows.slice(0, Math.max(0, room));
      room -= part.length;
      return { ...g, shown: part };
   });
   const drawn = groups.flatMap((g) => g.shown);
   const drawnIds = drawn.map((r) => r.userId);
   const faces = useCallFaces(preview ? [] : drawn.map((r) => r.userId));
   const filtered = Boolean(search.trim() || week || view.stage);
   // A name searched on the wrong list: say where they are instead of "nobody".
   const elsewhere =
      search.trim() && !view.shown ? stuckView(rows, { tab: 'all', search }).shown - stuckView(rows, { tab, search }).shown : 0;

   if (off) {
      return (
         <section className="bento bento-stuck" data-testid="stuck-people">
            <h1>Stuck people</h1>
            <p className="mt-3" data-testid="stuck-off">
               This list is not ready yet. It shows here as soon as it is switched on.
            </p>
         </section>
      );
   }

   return (
      <section className="bento bento-stuck ph-no-capture" data-clarity-mask="true" data-testid="stuck-people">
         <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <h1>Stuck people</h1>
            {preview ? null : (
               <>
                  <button type="button" disabled={loading} onClick={() => void load(true)} className="bento-link">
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
         <p className="bento-stuck-about">
            Where each person stopped, what stops them, and whose move it is. Only people who stopped in the last {LIST_DAYS} days, newest
            first. Tap a person to see more.
         </p>

         <div role="group" aria-label="Whose move" className="bento-chips">
            {TABS.map((t) => (
               <button
                  key={t.key}
                  type="button"
                  aria-pressed={tab === t.key}
                  onClick={() => pick({ list: t.key, step: null })}
                  className="bento-chip"
               >
                  {t.label}
                  <b>{loaded && !error ? counts[t.key] : '–'}</b>
               </button>
            ))}
         </div>

         <div className="bento-stuck-tools">
            <label className="bento-stuck-search">
               <span className="sr-only">Search by name</span>
               <Search aria-hidden className="size-[18px]" strokeWidth={2.4} />
               <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                     setSearch(e.target.value);
                     setLimit(PAGE);
                  }}
                  placeholder="Search a name"
                  className="bento-field"
               />
            </label>
            <div className="bento-stuck-toggles">
               <button type="button" aria-pressed={week} onClick={() => setWeek((v) => !v)} className="bento-step">
                  Joined this week
               </button>
            </div>
            {view.stages.length > 1 || view.stage ? (
               <div role="group" aria-label="Step" className="bento-stuck-steps">
                  <span className="bento-label">Step</span>
                  <button type="button" aria-pressed={!view.stage} onClick={() => pick({ step: null })} className="bento-step">
                     All
                  </button>
                  {view.stages.map((s) => (
                     <button
                        key={s.key}
                        type="button"
                        aria-pressed={view.stage === s.key}
                        onClick={() => pick({ step: view.stage === s.key ? null : s.key })}
                        className="bento-step"
                     >
                        {s.words}
                        <b>{s.count}</b>
                     </button>
                  ))}
               </div>
            ) : null}
         </div>

         {gone ? (
            <p role="status" className="bento-notice">
               {gone.old ? (
                  <>
                     {gone.no
                        ? 'That person looks like a no, so they are not on this list.'
                        : `That person stopped more than ${LIST_DAYS} days ago, so they are not on this list.`}{' '}
                     <Link className="bento-link" to={`/admin/user/${gone.id}`}>
                        Open their page
                     </Link>
                  </>
               ) : (
                  <BentoState tone="good">That person is not stuck right now.</BentoState>
               )}
            </p>
         ) : null}
         {leftOut.length && !error ? (
            <p className="bento-notice" data-testid="stuck-left-out">
               Look like a no, so not on this list. They still need your no:{' '}
               {leftOut.map((r, i) => (
                  <span key={r.userId}>
                     {i ? '; ' : ''}
                     <Link className="bento-link" to={`/admin/user/${r.userId}`}>
                        {r.name}
                     </Link>{' '}
                     ({r.why})
                  </span>
               ))}
            </p>
         ) : null}
         {error ? (
            <p role="alert" className="bento-notice">
               <BentoState tone="bad">
                  {rows.length ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the list.'} Tap Refresh to try again. ({error})
               </BentoState>
            </p>
         ) : null}
         {loading && !rows.length ? (
            <div aria-busy="true" aria-label="Loading the list" className="bento-tray bento-loading">
               {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="bento-wait h-[64px]" />
               ))}
            </div>
         ) : null}
         {loaded && !error && !view.shown ? (
            <div className="bento-tray bento-stuck-tray">
               <div className="bento-box py-8 text-center" data-tone="white">
                  <p>
                     {elsewhere
                        ? `Nobody here by that name. ${elsewhere} on the other lists.`
                        : filtered
                          ? 'Nobody matches.'
                          : tab === 'us'
                            ? 'Nothing needs you right now.'
                            : tab === 'all'
                              ? `Nobody got stuck in the last ${LIST_DAYS} days.`
                              : 'Nobody here right now.'}
                  </p>
                  {elsewhere ? (
                     <button
                        type="button"
                        className="bento-btn mt-3"
                        onClick={() => {
                           setWeek(false);
                           pick({ list: 'all', step: null });
                        }}
                     >
                        Show them
                     </button>
                  ) : filtered ? (
                     <button
                        type="button"
                        className="bento-btn mt-3"
                        onClick={() => {
                           setSearch('');
                           setWeek(false);
                           pick({ step: null });
                        }}
                     >
                        Show everyone
                     </button>
                  ) : null}
               </div>
            </div>
         ) : null}

         {drawn.length ? (
            <div className="bento-tray bento-stuck-tray">
               <div className="bento-sr-head" aria-hidden>
                  <span>Who and where</span>
                  <span>What stops them</span>
                  <span>Waiting</span>
                  <span>We can reach them by</span>
                  <span>Last told</span>
               </div>
               {groups.map((g) =>
                  g.shown.length ? (
                     <div key={g.key} role="group" aria-label={g.title} className="bento-stuck-group">
                        {tab === 'all' ? (
                           <>
                              <h2>
                                 {g.title} <span>{g.rows.length}</span>
                              </h2>
                              <p className="bento-dim bento-stuck-hint">{g.hint}</p>
                           </>
                        ) : null}
                        <ul className="bento-stuck-list">
                           {g.shown.map((r) => (
                              <Row
                                 key={r.userId}
                                 row={r}
                                 face={faces[r.userId]}
                                 open={openId === r.userId}
                                 listed={drawnIds}
                                 onToggle={() => setOpenId((id) => (id === r.userId ? null : r.userId))}
                              />
                           ))}
                        </ul>
                     </div>
                  ) : null
               )}
               {view.shown > drawn.length ? (
                  <div className="bento-stuck-more">
                     <button type="button" className="bento-btn" onClick={() => setLimit((n) => n + PAGE)}>
                        Show {Math.min(PAGE, view.shown - drawn.length)} more
                     </button>
                     <span className="bento-dim">
                        {drawn.length} of {view.shown} shown
                     </span>
                  </div>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

type RowProps = {
   row: StuckRow;
   face: AdminCallFace | undefined;
   open: boolean;
   /** Everyone on screen, in order: their page then offers Back, Previous and Next. */
   listed: readonly string[];
   onToggle: () => void;
};

/** One person = one line: who and which step, what stops them, how long, how we can reach them, what we told them. */
function Row({ row, face, open, listed, onToggle }: RowProps) {
   const panelId = `stuck-panel-${row.userId}`;
   return (
      <li
         className="bento-sr"
         id={`stuck-${row.userId}`}
         data-tone={row.list === 'us' ? 'butter' : undefined}
         data-open={open ? '' : undefined}
         data-testid="stuck-row"
      >
         <button type="button" className="bento-sr-line" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={onToggle}>
            <BentoPhoto className="bento-sr-photo" face={face} name={row.name.replace(/^@/, '')} />
            <span className="bento-sr-who">
               <b>{row.name}</b>
               <span>
                  {row.stageWords}
                  {row.amount ? ` · ${row.amount}` : ''}
               </span>
            </span>
            <span className="bento-sr-words" data-ours={row.lineGiven ? undefined : ''}>
               {row.line}
            </span>
            <span
               className="bento-sr-wait"
               data-late={row.late ? '' : undefined}
               title={row.since ? `Since ${bkk(row.since)}, Bangkok` : undefined}
            >
               {row.waiting ? (
                  <>
                     <span className="bento-sr-label">Waiting </span>
                     <b>{row.waiting}</b>
                  </>
               ) : null}
            </span>
            <span className="bento-sr-foot">
               <span className="bento-sr-reach">
                  {row.reach.tone === 'warn' ? <BentoState tone="warn">{row.reach.words}</BentoState> : row.reach.words}
               </span>
               <span className="bento-sr-told">
                  <span>{row.told}</span>
                  <span className="bento-sr-seen">{row.seen}</span>
               </span>
            </span>
            <ChevronDown aria-hidden className="bento-sr-fold" strokeWidth={2.6} />
         </button>
         {open ? <Opened row={row} id={panelId} listed={listed} /> : null}
      </li>
   );
}

/** Under the row (which has the whole sentence): the facts behind it one row each, what they were told, and where to go next. */
function Opened({ row, id, listed }: { row: StuckRow; id: string; listed: readonly string[] }) {
   const here = useLocation();
   const keepPlace = () =>
      saveTrail({ label: 'Stuck people', path: `${here.pathname}${here.search}`, ids: listed, scrollY: window.scrollY });
   const facts: Array<{ word: string; evidence: string; note?: string; list?: string[]; tone?: 'warn' }> = [
      ...(row.since ? [{ word: 'Stopped here', evidence: `${bkk(row.since)} Bangkok (${row.waiting})` }] : []),
      ...row.facts,
      ...(row.requestWords ? [{ word: 'Loan request', evidence: row.requestWords }] : []),
      ...(row.risk ? [{ word: 'Group', evidence: row.risk.label, list: row.risk.evidence }] : []),
      { word: 'Last told', evidence: row.toldAt },
      { word: 'Last seen', evidence: row.seenAt || 'Not seen' },
      {
         word: 'We can reach them by',
         evidence: row.reach.words,
         note: row.reach.note,
         tone: row.reach.tone === 'warn' ? 'warn' : undefined
      },
      ...(row.joined ? [{ word: 'Joined', evidence: bkk(row.joined) }] : [])
   ];
   return (
      <div className="bento-sr-panel" id={id} data-testid="stuck-opened">
         <dl className="bento-sr-facts">
            {facts.map((f) => (
               <div key={f.word}>
                  <dt>{f.word}</dt>
                  <dd>
                     {f.tone === 'warn' ? <BentoState tone="warn">{f.evidence}</BentoState> : f.evidence}
                     {f.list?.length ? (
                        <ul>
                           {f.list.map((line) => (
                              <li key={line}>{line}</li>
                           ))}
                        </ul>
                     ) : null}
                     {f.note ? <span className="bento-sr-note">{f.note}</span> : null}
                  </dd>
               </div>
            ))}
         </dl>
         <div className="bento-sr-acts">
            {rowLinks(row).map((link, i) => (
               <Link
                  className="bento-btn"
                  data-kind={i ? undefined : 'ink'}
                  key={link.to}
                  onClick={link.to.startsWith('/admin/user/') ? keepPlace : undefined}
                  to={link.to}
               >
                  {link.label}
               </Link>
            ))}
         </div>
      </div>
   );
}
