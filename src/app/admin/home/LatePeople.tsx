'use client';

import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';

import '@/app/admin/bento/home.css';
import { useLiveSeries } from '@/app/admin/charts/useLiveSeries';
import { saidWords } from '@/app/admin/collect/chatPromises';
import { type CollectActivity, loadCollectActivity, loadLateBook, saveTalk, type Talk } from '@/app/admin/collect/collectData';
import { agoWords, contactWords, promiseWords, whatsappLink } from '@/app/admin/collect/contactModel';
import { bandHref, type BookRow, collectCounts, type CollectCounts, rowsInBand, whenWords } from '@/app/admin/collect/lateBook';
import TalkSheet from '@/app/admin/collect/TalkSheet';
import { usd } from '@/app/admin/creditLineUi';
import { partyName } from '@/app/admin/directoryLoanFilter';
import { loadLateChats } from '@/app/admin/home/lateChats';
import LateNote from '@/app/admin/home/LateNote';
import { type LateContact, lateToContact } from '@/app/admin/home/lateToContact';
import { tryTwice } from '@/app/admin/home/tryTwice';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { loadOpenTeamNotes, type OpenTeamNote } from '@/app/admin/teamNotesApi';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { MESSENGER_INBOX_URL } from '@/lib/callQueue';

// Admin → Home, "Late: write to these people": the same late loans as Collect, one line a person, in the order to write
// to them (lateToContact.ts), with the ways the team really reaches people. Nothing here sends a message by itself:
// Messenger and WhatsApp open the chat for a person to type in, and "Talked to them" only saves what happened.

/** People shown before "Show all". */
const LATE_FIRST = 5;
const NO_NOTES: readonly OpenTeamNote[] = [];

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The same name as on Collect and Users. */
const nameOf = (person: LateContact) => partyName(person.loans[0].person, 'No name');
/** What to type in the inbox search: their Facebook name when we have it. */
const searchName = (person: LateContact) => (person.loans[0].person?.facebook_name ?? '').trim() || nameOf(person);

export type LateCounts = Pick<CollectCounts, 'latePeople' | 'lateDollars' | 'dueTodayPeople' | 'dueTodayDollars'>;

export interface LatePeopleViewProps {
   /** Who is late, in the order to write to them. Null = not read (yet): see `state`. */
   people: LateContact[] | null;
   /** From collectCounts: the same numbers as Collect and the menu. */
   counts: LateCounts | null;
   state: 'loading' | 'ready' | 'failed';
   /** The last refresh failed: the numbers are from before. */
   stale?: boolean;
   /** What we already did about them: still being read, read, or it could not be read (which is not "never"). */
   history: 'loading' | 'ready' | 'failed';
   /** The team's open notes, of everyone. */
   notes?: readonly OpenTeamNote[];
   notesFailed?: boolean;
   /** What they wrote on Messenger about paying could not be read. The rest is still true. */
   saidFailed?: boolean;
   /** The "not counted" marks could not be read. */
   labelsMissing?: boolean;
   /** The late number in the menu and on top is read apart from this box, and that read failed. */
   menuFailed?: boolean;
   today: string;
   now: number;
   /** "Saved for Ana." */
   notice?: string | null;
   onTalk?: (person: LateContact) => void;
   onReload?: () => void;
}

/** What we did last, in a few words. */
function Step({
   person,
   history,
   today,
   now
}: {
   person: LateContact;
   history: LatePeopleViewProps['history'];
   today: string;
   now: number;
}) {
   if (history === 'loading') return <span className="home-late-step">Checking the last contact…</span>;
   if (history === 'failed') return <span className="home-late-step">Last contact not loaded</span>;
   const tried = person.tried > 0 ? ` · called ${person.tried} ${person.tried === 1 ? 'time' : 'times'}` : '';
   if (person.said)
      return (
         <span
            className="home-late-step"
            data-step={person.step === 'promise-passed' || person.step === 'promised' ? person.step : 'wrote'}
            title={`They wrote ${agoWords(person.said.saidAt, now)}: “${person.said.words}”`}
         >
            {saidWords(person.said, person.promise, today)}
         </span>
      );
   if (person.promise)
      return (
         <span className="home-late-step" data-step={person.step} title={person.last?.note ?? undefined}>
            {promiseWords(person.promise, today)}
         </span>
      );
   if (person.wroteAt)
      return (
         <span
            className="home-late-step"
            data-step="wrote"
            title="They wrote or tapped a button on Messenger. Open the inbox to read it and answer."
         >
            Heard from them {agoWords(person.wroteAt, now)}
         </span>
      );
   if (person.typedAt)
      return (
         <span className="home-late-step" data-step="said" title="Somebody of the team typed to them in the Page inbox.">
            Written on Messenger {agoWords(person.typedAt, now)}
            {tried}
         </span>
      );
   return (
      <span
         className="home-late-step"
         data-step={person.last ? 'said' : undefined}
         title={person.last ? (person.last.note ?? undefined) : 'Automatic reminders are not shown here, and Messenger only since Dec 27.'}
      >
         {person.last ? contactWords(person.last, now) : 'No contact saved yet'}
         {tried}
      </span>
   );
}

function Row({
   person,
   trail,
   notes,
   history,
   today,
   now,
   said,
   onSaid,
   onTalk
}: {
   person: LateContact;
   trail: PersonLinkTrail;
   notes: OpenTeamNote[];
   history: LatePeopleViewProps['history'];
   today: string;
   now: number;
   said: string | null;
   onSaid: (text: string) => void;
   onTalk?: (person: LateContact) => void;
}) {
   const name = nameOf(person);
   const row = person.loans[0];
   const whatsapp = whatsappLink(row.person?.whatsapp_number);
   // The link opens by itself; the copy must not hold it back, or the browser blocks the new tab.
   const copyName = () => {
      const who = searchName(person);
      const fallback = () => onSaid(`The inbox is open in a new tab. Search there for: ${who}`);
      try {
         navigator.clipboard.writeText(who).then(() => onSaid(`Copied “${who}”. Paste it in the inbox search.`), fallback);
      } catch {
         fallback();
      }
   };
   return (
      <li className="home-late-row" data-testid="home-late-row">
         <p className="home-late-name">
            <PersonLink trail={trail} userId={person.userId}>
               {name}
            </PersonLink>
            {row.indonesia ? (
               <>
                  {' '}
                  <IndonesiaBadge compact />
               </>
            ) : null}
         </p>
         <p className="home-late-money">{usd(person.dollars)}</p>
         <p className="home-late-facts">
            <span className="home-late-when">
               {whenWords(person.daysLate)}
               {person.loans.length > 1 ? `, ${person.loans.length} loans` : ''}
            </span>
            <Step history={history} now={now} person={person} today={today} />
         </p>
         <div className="home-late-acts">
            <a
               className="home-act"
               data-kind="main"
               href={MESSENGER_INBOX_URL}
               onClick={copyName}
               rel="noopener noreferrer"
               target="_blank"
               title="Opens the Page inbox in a new tab and copies their name. Paste the name in the search there. Nothing is sent."
            >
               Messenger
            </a>
            {whatsapp ? (
               <a
                  className="home-act"
                  data-act="whatsapp"
                  href={whatsapp}
                  rel="noopener noreferrer"
                  target="_blank"
                  title="Opens a WhatsApp chat with their number. Nothing is sent."
               >
                  WhatsApp
               </a>
            ) : null}
            {onTalk ? (
               <button
                  className="home-act"
                  data-act="talk"
                  onClick={() => onTalk(person)}
                  title="Save what they said and the day they will pay. Nothing is sent to them."
                  type="button"
               >
                  Talked to them
               </button>
            ) : null}
         </div>
         {notes.length ? (
            <div className="home-late-note">
               <LateNote name={name} notes={notes} />
            </div>
         ) : null}
         {said ? (
            <p className="home-late-said" role="status">
               {said}
            </p>
         ) : null}
      </li>
   );
}

/** The box itself, from what was already read. */
export function LatePeopleView({
   people: list,
   counts,
   state,
   stale = false,
   history,
   notes = NO_NOTES,
   notesFailed = false,
   saidFailed = false,
   labelsMissing = false,
   menuFailed = false,
   today,
   now,
   notice,
   onTalk,
   onReload
}: LatePeopleViewProps) {
   const [all, setAll] = useState(false);
   const [said, setSaid] = useState<{ userId: string; text: string } | null>(null);
   const shown = list ? (all ? list : list.slice(0, LATE_FIRST)) : [];
   const trail: PersonLinkTrail = { label: 'Home · Late people', ids: (list ?? []).map((person) => person.userId) };
   const dueToday = counts && counts.dueTodayPeople > 0 ? counts : null;
   return (
      <section aria-labelledby="home-late-title" className="home-card ph-no-capture" data-clarity-mask="true" data-testid="home-late">
         <div className="home-head">
            <div>
               <h3 id="home-late-title" title="First who missed a promised day or was just in touch, then the newest late.">
                  <BentoIcon inline name="clock" size={26} />
                  Late: write to these people
               </h3>
               {list?.length ? (
                  <p className="sr-only">First who missed a promised day or was just in touch, then the newest late.</p>
               ) : null}
            </div>
            {counts && list?.length ? (
               <p className="home-sum" data-tone="blush">
                  <b>{counts.latePeople}</b> {counts.latePeople === 1 ? 'person' : 'people'} late
                  <span aria-hidden>·</span>
                  <b>{usd(counts.lateDollars)}</b>
               </p>
            ) : null}
         </div>

         {!list && state === 'failed' ? (
            <p className="home-say" data-tone="bad" role="alert">
               Could not load who is late.{' '}
               {onReload ? (
                  <button onClick={onReload} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}
         {!list && state !== 'failed' ? (
            <div aria-busy="true" aria-label="Loading who is late" className="home-wait">
               <span />
               <span />
               <span />
            </div>
         ) : null}

         {list && stale ? (
            <p className="home-say" data-tone="bad" role="alert">
               Could not refresh. These numbers may be old.{' '}
               {onReload ? (
                  <button onClick={onReload} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}
         {list && !stale && menuFailed ? (
            <p className="home-say" data-tone="bad" role="alert">
               Could not refresh the late number in the menu. The list here is new.{' '}
               {onReload ? (
                  <button onClick={onReload} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}
         {list && labelsMissing ? (
            <p className="home-say" data-tone="warn">
               Could not read the “not counted” marks, so those loans are in the late numbers for now.
            </p>
         ) : null}
         {list?.length && history === 'failed' ? (
            <p className="home-say" data-tone="warn" role="alert">
               Could not load what we already did. Look in Collect before you write, so nobody is asked twice.
            </p>
         ) : null}
         {list?.length && notesFailed ? (
            <p className="home-say" data-tone="warn" role="alert">
               Could not load the team notes. Look at their page before you write or call.
            </p>
         ) : null}
         {list?.length && saidFailed ? (
            <p className="home-say" data-tone="warn" role="alert">
               Could not load what they said on Messenger about paying. Look in the chat before you write.
            </p>
         ) : null}
         {notice ? (
            <p className="home-say home-good" role="status">
               {notice}
            </p>
         ) : null}

         {list && !list.length ? <p className="home-good mt-2">Nobody is late.</p> : null}
         {shown.length ? (
            <ul className="home-late-list">
               {shown.map((person) => (
                  <Row
                     history={history}
                     key={person.userId}
                     notes={notes.filter((note) => note.userId === person.userId)}
                     now={now}
                     onSaid={(text) => setSaid({ userId: person.userId, text })}
                     onTalk={onTalk}
                     person={person}
                     said={said?.userId === person.userId ? said.text : null}
                     today={today}
                     trail={trail}
                  />
               ))}
            </ul>
         ) : null}

         {list?.length || dueToday ? (
            <div className="home-late-foot">
               {list && list.length > LATE_FIRST ? (
                  <button aria-expanded={all} className="home-more" onClick={() => setAll(!all)} type="button">
                     {all ? `Show only the first ${LATE_FIRST}` : `Show all ${list.length}`}
                  </button>
               ) : (
                  <span />
               )}
               {dueToday ? (
                  <p className="home-today">
                     Due today: {people(dueToday.dueTodayPeople)}, {usd(dueToday.dueTodayDollars)}.{' '}
                     <Link to={bandHref('today')}>See who</Link>
                  </p>
               ) : null}
               {list?.length ? (
                  <Link className="home-link" to={bandHref('late')}>
                     Open in Collect
                  </Link>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}

/** Reads the late loans, what we did about them and the team notes, and saves a talk the way Collect does. */
export default function LatePeople({
   menuFailed = false,
   onRetryMenu
}: {
   /** The menu's own late number could not be read: "Try again" here reads that one again too. */
   menuFailed?: boolean;
   onRetryMenu?: () => void;
}) {
   const [talking, setTalking] = useState<BookRow | null>(null);
   const [notice, setNotice] = useState<string | null>(null);
   // "Nudged 5 minutes ago" keeps counting while the page stays open.
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 60_000);
      return () => window.clearInterval(timer);
   }, []);

   const book = useLiveSeries(['loans', 'admin_audit_logs'], () => tryTwice(() => loadLateBook()));
   const data = book.data;
   const activity = useLiveSeries<CollectActivity | null>(
      ['admin_audit_logs'],
      async () => (data ? loadCollectActivity(data) : null),
      data ? data.rows.map((row) => row.loanId).join(',') : ''
   );
   const notes = useLiveSeries([], loadOpenTeamNotes);

   const late = data ? rowsInBand(data, 'late') : [];
   const lateIds = [...new Set(late.map((row) => row.userId))].sort();
   const chats = useLiveSeries(
      [],
      async () => (data ? tryTwice(() => loadLateChats(lateIds)) : null),
      data ? `late:${lateIds.join()}` : ''
   );
   // Back from the inbox in the other tab: somebody we wrote to there is written to here too.
   const reloadChats = chats.reload;
   useEffect(() => {
      const back = () => {
         if (document.visibilityState === 'visible') reloadChats();
      };
      document.addEventListener('visibilitychange', back);
      return () => document.removeEventListener('visibilitychange', back);
   }, [reloadChats]);

   // A chat read that failed before it ever worked is `stale` without numbers.
   const unread =
      activity.state === 'failed' || (activity.data && !activity.data.contacts) || chats.state === 'failed' || (chats.stale && !chats.data);
   const history = unread ? 'failed' : activity.data && chats.data ? 'ready' : 'loading';
   const list = data ? lateToContact(late, activity.data, data.today, now, chats.data) : null;

   const onSaveTalk = async (row: BookRow, talk: Talk) => {
      if (!data) return;
      // Saved before the call list came in: read it first, or the talk would miss it.
      const { calls } = activity.data ?? (await loadCollectActivity(data));
      const result = await saveTalk(row, talk, calls?.get(row.loanId));
      const name = partyName(row.person, 'No name');
      setTalking(null);
      setNotice(result === 'closed' ? `${name} already paid.` : `Saved for ${name}.`);
      activity.reload();
      if (result === 'closed') book.reload();
   };

   return (
      <>
         <LatePeopleView
            counts={data ? collectCounts(data) : null}
            history={history}
            labelsMissing={data?.labelsMissing}
            notes={notes.data ?? []}
            notesFailed={notes.state === 'failed'}
            saidFailed={activity.data?.said === null}
            notice={notice}
            menuFailed={menuFailed}
            now={now}
            onReload={() => {
               book.reload();
               if (menuFailed) onRetryMenu?.();
            }}
            onTalk={(person) => setTalking(person.loans[0])}
            people={list}
            stale={book.stale}
            state={book.state}
            today={data?.today ?? ''}
         />
         {talking && data ? (
            <TalkSheet
               call={activity.data?.calls?.get(talking.loanId)}
               name={partyName(talking.person, 'No name')}
               onClose={() => setTalking(null)}
               onSave={onSaveTalk}
               row={talking}
               today={data.today}
            />
         ) : null}
      </>
   );
}
