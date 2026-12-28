'use client';

import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import '@/app/admin/bento/home.css';
import { useWaitingForClaude, waitingForClaudeLine } from '@/app/admin/claudeReads/waitingPapers';
import {
   firstItems,
   homeChipCounts,
   type HomeWorkGroup,
   type HomeWorkItem,
   isQuiet,
   olderWork,
   orderGroups,
   waitingWords,
   withAlso,
   workStatus
} from '@/app/admin/home/homeWorkModel';
import { retryHomeWork, useHomeWork } from '@/app/admin/home/homeWorkStore';
import { workArt } from '@/app/admin/home/workArt';
import type { AppLinks } from '@/app/admin/proof/linkMarks';
import { useAppLinks } from '@/app/admin/proof/linkMarksApi';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';

// Admin → Home: what waits for a yes or no from George or Emma, and the small jobs (bills, notes, refunds). Only what
// came in this week is listed, a few small boxes side by side; what is older is one quiet line at the end. The late
// people have their own box on Home (LatePeople.tsx), so they are not drawn here, but they still count for what this
// box may say. The rules are in homeWorkModel.ts, the reads in homeData.ts.

const LONG_WAIT_MS = 3 * 86_400_000;
/** Drawn in its own box on Home. */
const ELSEWHERE = 'late';
/** The other box on Home names these people: with `decisionNames` off they are a number and a link here. */
const DECISIONS = new Set(['calls', 'pre-screening', 'income-docs', 'proof-requests', 'requests']);

/** Boxes side by side on a wide screen. */
const COLUMN_KEYS = ['first', 'second', 'third'];
const COLUMNS = COLUMN_KEYS.length;
/** Roughly how tall a box is, in rows: only to share the boxes out evenly. */
const tall = (group: HomeWorkGroup, names: boolean) =>
   1 + (names ? firstItems(group).shown.length * 1.2 : 0) + (group.state === 'failed' ? 1 : 0);

/**
 * Shares the boxes over the columns, each into the shortest one so far: the most pressing ones end up across the top
 * and no column has a hole under it. `place` is the box's place in the list, for a narrow screen. Pure.
 */
export function packBoxes<T>(boxes: readonly T[], height: (box: T) => number, columns = COLUMNS): Array<Array<{ box: T; place: number }>> {
   const packed = Array.from({ length: columns }, () => ({ height: 0, boxes: [] as Array<{ box: T; place: number }> }));
   boxes.forEach((box, place) => {
      const shortest = packed.reduce((best, column) => (column.height < best.height ? column : best));
      shortest.boxes.push({ box, place });
      shortest.height += height(box);
   });
   return packed.map((column) => column.boxes);
}

function Row({ item, group, now }: { item: HomeWorkItem; group: HomeWorkGroup; now: number }) {
   const waiting = group.planned ? '' : waitingWords(item.waitingSince, now);
   const long = now - Date.parse(item.waitingSince ?? '') >= LONG_WAIT_MS;
   return (
      <li className="home-item">
         <div>
            {item.userId ? (
               <PersonLink
                  userId={item.userId}
                  className="home-item-name"
                  trail={{ label: group.title, ids: group.items.map((entry) => entry.userId) }}
               >
                  {item.title}
               </PersonLink>
            ) : (
               <Link to={item.href} className="home-item-name">
                  {item.title}
               </Link>
            )}
            {item.detail || waiting ? (
               <p className="home-item-more">
                  {item.detail}
                  {item.detail && waiting ? ' · ' : ''}
                  {long ? <b>{waiting}</b> : waiting}
               </p>
            ) : null}
         </div>
         <Link to={item.href} className="home-item-open" aria-label={`Open ${item.title}, ${group.title}`}>
            Open
         </Link>
      </li>
   );
}

function Group({ group, now, names, place }: { group: HomeWorkGroup; now: number; names: boolean; place: number }) {
   const { shown, seeAll } = firstItems(group);
   const art = workArt(group.key);
   return (
      <section className="home-group" style={{ order: place }}>
         <div className="home-group-head">
            {art ? <BentoIcon name={art} size={24} /> : null}
            <h4>{group.title}</h4>
            {group.total ? (
               <span className="home-count" data-tone={!group.planned && group.tone === 'now' ? 'now' : undefined}>
                  {group.total}
               </span>
            ) : null}
            {seeAll || (!names && group.total) ? (
               <Link to={group.seeAllHref} className="home-group-all">
                  See all {group.total}
               </Link>
            ) : null}
         </div>
         {group.state === 'failed' ? (
            <p className="home-group-failed" role="status">
               Couldn&apos;t load “{group.title}”.{group.total ? ' This list may be old.' : ''}{' '}
               {group.retry ? (
                  <button onClick={group.retry} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}
         {names && shown.length ? (
            <ul>
               {shown.map((item) => (
                  <Row group={group} item={item} key={item.id} now={now} />
               ))}
            </ul>
         ) : null}
      </section>
   );
}

/**
 * The list itself, from groups already read. `decisionNames` off: calls, pre-screenings, income papers, proof and loan
 * requests show their number and a link only (another box on Home names those people).
 */
export function HomeWorklistView({
   groups,
   now,
   decisionNames = true,
   appLinks,
   waitingForClaude = 0
}: {
   groups: HomeWorkGroup[];
   now: number;
   decisionNames?: boolean;
   /** Proof links the app deals with by itself: not counted above, one quiet line. */
   appLinks?: AppLinks;
   /** Income papers in Claude's waiting line: not counted above, one quiet line. */
   waitingForClaude?: number;
}) {
   const ordered = withAlso(orderGroups(groups));
   // The late people count for what may be said here, though they are drawn in their own box.
   const status = workStatus(ordered);
   const here = ordered.filter((group) => group.key !== ELSEWHERE);
   const { badge } = homeChipCounts(here);
   const open = here.filter((group) => group.state === 'failed' || (group.total > 0 && !isQuiet(group)));
   const waitingLine = waitingForClaudeLine(waitingForClaude);
   const named = (group: HomeWorkGroup) => decisionNames || !DECISIONS.has(group.key);
   const chips = open.filter((group) => !named(group) && group.state !== 'failed');
   const boxes = open.filter((group) => !chips.includes(group));
   const quiet = here.filter((group) => group.total > 0 && isQuiet(group) && group.state !== 'failed');
   const loading = here.filter((group) => group.state === 'loading' && !group.total);
   const older = olderWork(here);
   const checking = loading.length > 0 || (status === 'loading' && !open.length);
   return (
      <section aria-labelledby="home-work-title" className="home-card" data-testid="home-work">
         <div className="home-head">
            <div>
               <h3 id="home-work-title" title="What came in this week, the longest wait first.">
                  <BentoIcon inline name="checks" size={26} />
                  Waiting for our answer
               </h3>
               {open.length ? <p className="sr-only">What came in this week, the longest wait first.</p> : null}
            </div>
            {badge ? (
               <p className="home-sum" data-tone="butter">
                  <b>{badge}</b> waiting
               </p>
            ) : null}
         </div>
         {status === 'empty' ? <p className="home-good mt-2">Nothing needs you right now.</p> : null}
         {status === 'quiet-only' ? <p className="home-good mt-2">Nothing urgent.</p> : null}
         {(status === 'work' || status === 'unsure') && !open.length && !checking ? (
            <p className="home-good mt-2">{older.length ? 'Nothing new this week.' : 'Nothing else is waiting for our answer.'}</p>
         ) : null}
         {chips.length ? (
            <div className="home-work-chips">
               {chips.map((group) => (
                  <Link className="bento-chip" key={group.key} to={group.seeAllHref}>
                     <b>{group.total}</b> {group.title}
                  </Link>
               ))}
            </div>
         ) : null}
         {boxes.length ? (
            <div className="home-groups">
               {packBoxes(boxes, (group) => tall(group, named(group))).map((column, i) => (
                  <div className="home-groups-col" key={COLUMN_KEYS[i]}>
                     {column.map(({ box, place }) => (
                        <Group group={box} key={box.key} names={named(box)} now={now} place={place} />
                     ))}
                  </div>
               ))}
            </div>
         ) : null}
         {checking || appLinks?.total || waitingLine || older.length || quiet.length ? (
            <div className="home-lines">
               {checking ? (
                  <p className="home-line" role="status">
                     {open.length
                        ? `Still checking: ${loading.map((group) => (group.short ?? group.title).toLowerCase()).join(', ')}…`
                        : 'Checking what needs you…'}
                  </p>
               ) : null}
               {appLinks?.total ? (
                  <p className="home-line" data-testid="home-app-links">
                     <span>Proof sent in:</span>
                     <Link to="/admin/proof-requests?show=app">
                        {`The app is on ${appLinks.total} more: it asks ${appLinks.asks} again, it closes ${appLinks.closes}.`}
                     </Link>
                  </p>
               ) : null}
               {waitingLine ? (
                  <p className="home-line" data-testid="home-waits-claude">
                     <span>Income papers:</span>
                     <Link to="/admin/claude-reads">{waitingLine}</Link>
                  </p>
               ) : null}
               {older.length ? (
                  <p className="home-line" data-testid="home-older">
                     <span>Older than a week, still undecided:</span>
                     {older.map((kind) => (
                        <Link key={kind.key} to={kind.href}>
                           {kind.label} <b>{kind.total}</b>
                        </Link>
                     ))}
                  </p>
               ) : null}
               {quiet.length ? (
                  <p className="home-line">
                     <span>When you have a minute:</span>
                     {quiet.map((group) => (
                        <Link key={group.key} to={group.seeAllHref}>
                           {group.title} <b>{group.total}</b>
                        </Link>
                     ))}
                  </p>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

/** Reads its own groups; `extraGroups` = groups loaded elsewhere, merged into the same order (same key = replaces ours). */
export default function HomeWorklist({ extraGroups, decisionNames = true }: { extraGroups?: HomeWorkGroup[]; decisionNames?: boolean }) {
   const own = useHomeWork();
   const appLinks = useAppLinks();
   const waitingForClaude = useWaitingForClaude();
   // "waiting 5 min" keeps counting while the page stays open.
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 60_000);
      return () => window.clearInterval(timer);
   }, []);
   const ours = own.map((group) => ({ ...group, retry: () => void retryHomeWork(group.key) }));
   return (
      <HomeWorklistView
         appLinks={appLinks}
         decisionNames={decisionNames}
         groups={[...ours, ...(extraGroups ?? [])]}
         now={now}
         waitingForClaude={waitingForClaude}
      />
   );
}
