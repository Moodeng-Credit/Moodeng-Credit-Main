'use client';

import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDown, Search, Send } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

import type { AdminCallFace } from '@/app/admin/adminSupabase';
import { BentoPhoto, BentoState } from '@/app/admin/bento/Bento';
import { BentoChips, BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/path.css';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/stuck.css';
import { useCallFaces } from '@/app/admin/CallFaces';
import { bkk } from '@/app/admin/requestPipeline';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import MissingItems from '@/app/admin/stuck/MissingItems';
import { PathCounts, PathKeyLine, PathLine, PathMark } from '@/app/admin/stuck/PathLine';
import { pathStops, stopWords } from '@/app/admin/stuck/pathStops';
import { loadStuckAll } from '@/app/admin/stuck/stuckApi';
import {
   isStep,
   leftOutRows,
   LIST_DAYS,
   type Paths,
   quietRows,
   rowLinks,
   type SortKey,
   SORTS,
   type StepKey,
   type StuckFacts,
   type StuckRow,
   stuckRows,
   stuckView,
   tabCounts,
   type TabKey,
   TABS
} from '@/app/admin/stuck/stuckModel';
import UnstickLink, { useClaudeFolder } from '@/app/admin/stuck/UnstickLink';
import UpdateBox from '@/app/admin/stuck/UpdateBox';
import { saveTrail } from '@/app/admin/trail/adminTrail';

import { PATH_KEYS, pathLabel } from '../../../../supabase/functions/_shared/personPath';

// Approvals → Stuck people (/admin/stuck): everyone who started, is not finished and stopped in the last 7 days. Each has
// a line of dots, one for every part of the way to a loan: what is done, what is missing, and the dot they stand on
// (PathLine.tsx). What is missing is red, and a button: it says what came, what counts and what to do (MissingItems.tsx).
// Ranked by how far they are. A tap on a person drops their details down under their row, with "Send an
// update" (UpdateBox.tsx): the only thing here that messages a borrower, and only after a person read the words.
// "Get unstuck with Claude" (UnstickLink.tsx) opens Claude on this admin's computer for that one person.
// Nothing here decides anything. Links: ?list=them, ?step=payslip (a dot), ?person=<user id>.

/** How many people are drawn at once; the rest come with "Show more". */
const PAGE = 60;
const isTab = (v: string | null): v is TabKey => TABS.some((t) => t.key === v);
const errorWords = (e: unknown) => (e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? 'That did not work.'));

/** What the shut fold says: the dot picked, else the dot most people stand on. */
const standHint = (steps: Record<StepKey, number>, picked: StepKey | null) => {
   if (picked) return `Only ${picked === 'other' ? 'not on a dot' : pathLabel(picked)}`;
   const [key, n] = PATH_KEYS.map((k) => [k, steps[k]] as const).reduce((a, b) => (b[1] > a[1] ? b : a));
   return n ? `Most at ${pathLabel(key)}: ${n}` : '';
};

type Props = {
   /** For tests and the look check: skip the database. facts = null: the database does not have the list yet. */
   preview?: { facts: StuckFacts[] | null; now: number; paths?: Paths | null; claude?: string };
};

export default function StuckPeopleSection({ preview }: Props) {
   const [params, setParams] = useSearchParams();
   const [facts, setFacts] = useState<StuckFacts[]>(preview?.facts ?? []);
   const [paths, setPaths] = useState<Paths | null>(preview?.paths ?? null);
   const [sort, setSort] = useState<SortKey>('close');
   const [off, setOff] = useState(preview ? preview.facts === null : false);
   const [loading, setLoading] = useState(!preview);
   const [error, setError] = useState<string | null>(null);
   const [now, setNow] = useState(preview?.now ?? Date.now());
   const [search, setSearch] = useState('');
   const [week, setWeek] = useState(false);
   const [limit, setLimit] = useState(PAGE);
   const [openId, setOpenId] = useState<string | null>(null);
   // Opened by the row's own "Send an update": the words are asked for at once.
   const [tellId, setTellId] = useState<string | null>(null);
   // Someone a link asked for who is not on the list: said once, above the list. old = they stopped over 7 days ago.
   const [gone, setGone] = useState<{ id: string; old: boolean; no: boolean; quiet: boolean } | null>(null);
   const asked = useRef(params.get('person'));
   const folder = useClaudeFolder(preview);

   const listParam = params.get('list');
   const tab: TabKey = isTab(listParam) ? listParam : 'all';
   const stepParam = params.get('step');
   const step = isStep(stepParam) ? stepParam : null;
   const pick = (next: { list?: TabKey; step?: StepKey | null }) => {
      const list = next.list ?? tab;
      const nextStep = next.step === undefined ? step : next.step;
      setParams({ ...(list === 'all' ? {} : { list }), ...(nextStep ? { step: nextStep } : {}) }, { replace: true });
      setLimit(PAGE);
      setOpenId(null);
      setTellId(null);
   };

   const load = useCallback(
      async (fresh: boolean) => {
         if (preview) return;
         setLoading(true);
         try {
            const got = await loadStuckAll(fresh);
            if (got.on) {
               setFacts(got.facts);
               setPaths(got.paths);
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

   const rows = useMemo(() => stuckRows(facts, now, paths ?? {}), [facts, now, paths]);
   const leftOut = useMemo(() => leftOutRows(facts, now), [facts, now]);
   const quiet = useMemo(() => quietRows(facts, now), [facts, now]);
   const counts = useMemo(() => tabCounts(rows), [rows]);
   const view = useMemo(
      () => stuckView(rows, { tab, step, sort, search, joinedDays: week ? 7 : null, now }),
      [rows, tab, step, sort, search, week, now]
   );
   const loaded = !loading || rows.length > 0;

   // A link to one person (the team's Telegram posts): their list, their row open and on screen.
   useEffect(() => {
      const id = asked.current;
      if (!id || loading || error || off) return;
      asked.current = null;
      const hit = rows.find((r) => r.userId === id);
      if (!hit) {
         setGone({
            id,
            old: facts.some((f) => f.user_id === id),
            no: leftOut.some((r) => r.userId === id),
            quiet: quiet.some((r) => r.userId === id)
         });
         setParams({}, { replace: true });
         return;
      }
      setParams(hit.list === 'other' ? {} : { list: hit.list }, { replace: true });
      setLimit(Number.MAX_SAFE_INTEGER);
      setOpenId(id);
      requestAnimationFrame(() => document.getElementById(`stuck-${id}`)?.scrollIntoView({ block: 'center' }));
   }, [facts, rows, leftOut, quiet, loading, error, off, setParams]);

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
   const filtered = Boolean(search.trim() || week || view.step);
   // A name searched on the wrong list: say where they are instead of "nobody".
   const elsewhere =
      search.trim() && !view.shown ? stuckView(rows, { tab: 'all', search }).shown - stuckView(rows, { tab, search }).shown : 0;

   if (off) {
      return (
         <section className="bento bento-stuck" data-testid="stuck-people">
            <BentoPageHead tab="stuck" title="Stuck people" />
            <p className="mt-3" data-testid="stuck-off">
               This list is not ready yet. It shows here as soon as it is switched on.
            </p>
         </section>
      );
   }

   return (
      <section className="bento bento-stuck ph-no-capture" data-clarity-mask="true" data-testid="stuck-people">
         <BentoPageHead
            help={
               <>
                  <p className="bento-stuck-about">
                     How far each person has come, where they stopped, and whose move it is. Only people who stopped in the last {LIST_DAYS}{' '}
                     days, and everyone who still waits for your yes or no. Somebody who has not sent the interview leaves the list when
                     they do not answer us for a day. Red is missing: tap it to see why and what counts. Tap a person to see more.
                  </p>
                  <PathKeyLine />
               </>
            }
            loading={loading}
            onRefresh={preview ? undefined : () => void load(true)}
            tab="stuck"
            title="Stuck people"
            updatedAt={!preview && loaded && !error ? now : null}
         />

         <div className="bento-stuck-top">
            <BentoChips
               chips={TABS.map((t) => ({ id: t.key, label: t.label, count: loaded && !error ? counts[t.key] : null }))}
               label="Whose move"
               onPick={(key) => pick({ list: key, step: null })}
               picked={tab}
            />
            {view.steps && loaded && !error && rows.length ? (
               <BentoFold hint={standHint(view.steps, view.step)} startOpen={Boolean(view.step)} title="Where they stand">
                  <PathCounts onPick={(key) => pick({ step: key })} picked={view.step} steps={view.steps} />
               </BentoFold>
            ) : null}
         </div>
         {rows.length && !paths && !loading && !error ? (
            <p className="bento-notice" role="status">
               <BentoState tone="warn">The dots could not be loaded. The list itself is right. Tap Refresh to try again.</BentoState>
            </p>
         ) : null}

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
            <div className="bento-stuck-picks">
               <div role="group" aria-label="Who comes first" className="bento-stuck-steps">
                  {SORTS.map((s) => (
                     <button
                        key={s.key}
                        type="button"
                        aria-pressed={sort === s.key}
                        onClick={() => setSort(s.key)}
                        className="bento-step"
                        title={s.hint}
                     >
                        {s.label}
                     </button>
                  ))}
               </div>
               <div className="bento-stuck-toggles">
                  <button type="button" aria-pressed={week} onClick={() => setWeek((v) => !v)} className="bento-step">
                     Joined this week
                  </button>
                  {view.steps?.other ? (
                     <button
                        type="button"
                        aria-pressed={view.step === 'other'}
                        onClick={() => pick({ step: view.step === 'other' ? null : 'other' })}
                        className="bento-step"
                     >
                        Not on a dot
                        <b>{view.steps.other}</b>
                     </button>
                  ) : null}
               </div>
            </div>
         </div>

         {gone ? (
            <p role="status" className="bento-notice">
               {gone.old ? (
                  <>
                     {gone.no
                        ? 'That person looks like a no, so they are not on this list.'
                        : gone.quiet
                          ? 'We asked that person, and they did not answer for over a day. They come back on this list with the next thing they do.'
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
            <div aria-busy="true" className="bento-tray bento-stuck-tray" data-testid="stuck-loading" role="status">
               <div className="bento-box bento-stuck-wait" data-tone="white">
                  <BentoIcon name="papers" size={72} />
                  <h2>Reading everybody’s papers</h2>
                  <p>
                     We look at what each person sent, so this takes 10 to 20 seconds. The list shows by itself. You do not need to tap
                     anything.
                  </p>
                  <span aria-hidden className="bento-stuck-wait-bar" />
               </div>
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
               {groups.map((g) =>
                  g.shown.length ? (
                     <div key={g.key} role="group" aria-label={g.title} className="bento-stuck-group">
                        {tab === 'all' ? (
                           <div className="bento-stuck-group-head">
                              <h2>
                                 {g.title} <span>{g.rows.length}</span>
                              </h2>
                              <p className="bento-dim bento-stuck-hint">{g.hint}</p>
                           </div>
                        ) : null}
                        <ul className="bento-stuck-list">
                           {g.shown.map((r, i) => (
                              <Row
                                 key={r.userId}
                                 row={r}
                                 rank={i + 1}
                                 face={faces[r.userId]}
                                 folder={folder}
                                 open={openId === r.userId}
                                 listed={drawnIds}
                                 tell={tellId === r.userId}
                                 onSent={() => void load(false)}
                                 onTell={() => {
                                    setOpenId(r.userId);
                                    setTellId(r.userId);
                                 }}
                                 onToggle={() => {
                                    setOpenId((id) => (id === r.userId ? null : r.userId));
                                    setTellId(null);
                                 }}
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

         {quiet.length && loaded && !error ? (
            <details className="bento-notice mt-4 !block" data-testid="stuck-quiet">
               <summary className="cursor-pointer font-bold">
                  No answer for over a day ({quiet.length}): off the ranking until they do something
               </summary>
               <ul className="mt-2">
                  {quiet.map((r) => (
                     <li key={r.userId}>
                        <Link className="bento-link" to={`/admin/user/${r.userId}`}>
                           {r.name}
                        </Link>
                        : {r.line}
                     </li>
                  ))}
               </ul>
            </details>
         ) : null}
      </section>
   );
}

type RowProps = {
   row: StuckRow;
   /** Their place in this list, 1 = first. */
   rank: number;
   face: AdminCallFace | undefined;
   /** Where Claude works on this admin's computer. null = no Claude button. */
   folder: string | null;
   open: boolean;
   /** The row's own "Send an update" opened it. */
   tell: boolean;
   /** Everyone on screen, in order: their page then offers Back, Previous and Next. */
   listed: readonly string[];
   onToggle: () => void;
   onTell: () => void;
   onSent: () => void;
};

/** One person: who, what stops them, what is missing, how we can reach them and what we told them; and beside it their line of dots. */
function Row({ row, rank, face, folder, open, tell, listed, onToggle, onTell, onSent }: RowProps) {
   const panelId = `stuck-panel-${row.userId}`;
   const { path, update } = row;
   // Not for somebody told a moment ago, or whom nothing reaches. Claude is for exactly those too.
   const canTell = !update?.fresh && row.reach.tone !== 'warn';
   const [item, setItem] = useState<string | null>(null);
   const { groups, items, done, total } = useMemo(() => pathStops(path, row.items), [path, row.items]);
   const opens = useMemo(() => new Set(items.map((i) => i.dot)), [items]);
   const [, work] = rowLinks(row);
   // The whole card opens, as before; what is a button or a text on its own does its own thing.
   const onCard = (e: MouseEvent) => {
      if (!(e.target as Element).closest('button, a, .bento-miss')) onToggle();
   };
   return (
      <li
         className="bento-sr"
         id={`stuck-${row.userId}`}
         data-tone={row.list === 'us' ? 'butter' : undefined}
         data-claude={folder ? '' : undefined}
         data-open={open ? '' : undefined}
         data-testid="stuck-row"
      >
         {/* The keyboard has the button around the name. */}
         <div className="bento-sr-line" onClick={onCard}>
            <span className="bento-sr-face">
               <BentoPhoto className="bento-sr-photo" face={face} name={row.name.replace(/^@/, '')} />
               <span className="bento-sr-rank">
                  <span className="sr-only">Number </span>
                  {rank}
               </span>
            </span>
            <button
               type="button"
               className="bento-sr-who"
               aria-expanded={open}
               aria-controls={open ? panelId : undefined}
               onClick={onToggle}
            >
               <b>{row.name}</b>
               <span>
                  {row.stageWords}
                  {row.amount ? ` · ${row.amount}` : ''}
                  {path ? ` · ${path.done} of ${path.total} done` : ''}
               </span>
            </button>
            {/* On the line it stands under their dot. */}
            {path?.here ? null : (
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
            )}
            <span className="bento-sr-words" data-ours={row.lineGiven ? undefined : ''}>
               {row.line}
               {row.gaps.map((gap) => (
                  <span className="bento-sr-gap" data-testid="stuck-gap" key={gap}>
                     {gap}
                  </span>
               ))}
            </span>
            <div className="bento-sr-miss">
               <MissingItems
                  renderActions={(i) =>
                     i.who === 'them' ? (
                        canTell ? (
                           <button className="bento-btn" onClick={onTell} type="button">
                              <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                              Send an update
                           </button>
                        ) : null
                     ) : i.who === 'us' ? (
                        <Link className="bento-btn" to={(work ?? rowLinks(row)[0]).to}>
                           {(work ?? rowLinks(row)[0]).label}
                        </Link>
                     ) : null
                  }
                  canTell={canTell}
                  items={items}
                  onPick={setItem}
                  picked={item}
               />
            </div>
            {path ? (
               <span className="bento-sr-path">
                  <PathLine
                     done={done}
                     groups={groups}
                     late={row.late}
                     onDot={(dot) => {
                        const key = items.find((i) => i.dot === dot)?.key ?? null;
                        setItem((was) => (was === key ? null : key));
                     }}
                     opens={opens}
                     total={total}
                     waiting={row.waiting}
                  />
               </span>
            ) : null}
            <span className="bento-sr-foot">
               <span className="bento-sr-reach">
                  {row.reach.tone === 'warn' ? <BentoState tone="warn">{row.reach.words}</BentoState> : row.reach.words}
               </span>
               <span className="bento-sr-told">
                  <span>{update?.words ?? row.told}</span>
                  <span className="bento-sr-seen">{row.seen}</span>
               </span>
            </span>
            <ChevronDown aria-hidden className="bento-sr-fold" strokeWidth={2.6} />
         </div>
         {open || !(canTell || folder) ? null : (
            <div className="bento-sr-do">
               <UnstickLink folder={folder} name={row.name} userId={row.userId} />
               {canTell ? (
                  <button aria-label={`Send ${row.name} an update`} className="bento-btn" onClick={onTell} type="button">
                     <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                     Send an update
                  </button>
               ) : null}
            </div>
         )}
         {open ? <Opened folder={folder} id={panelId} listed={listed} onSent={onSent} row={row} tell={tell} /> : null}
      </li>
   );
}

type OpenedProps = { row: StuckRow; folder: string | null; id: string; listed: readonly string[]; tell: boolean; onSent: () => void };

/** Under the row (which has the whole sentence): the update, every dot in words, the facts behind it, and where to go next. */
function Opened({ row, folder, id, listed, tell, onSent }: OpenedProps) {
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
         <UpdateBox name={row.name} onSent={onSent} seen={row.update} start={tell} userId={row.userId} />
         {row.path ? (
            <ul className="bento-sr-dots" data-testid="stuck-dots">
               {pathStops(row.path, row.items)
                  .groups.flatMap((g) => g.stops)
                  .filter((s) => s.mark !== 'none' && (s.mark !== 'later' || s.full))
                  .map((s) => (
                     <li data-here={s.here ? '' : undefined} key={s.key}>
                        <PathMark mark={s.mark} />
                        <span>{stopWords(s)}</span>
                     </li>
                  ))}
            </ul>
         ) : null}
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
            <UnstickLink folder={folder} name={row.name} userId={row.userId} />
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
