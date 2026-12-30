import { type ReactNode, useEffect, useState } from 'react';

import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, ExternalLink } from 'lucide-react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';

import { Clay, Ring, SavedCard, useSavedNote } from '@/app/follow-up/parts';
import {
   BUTTON,
   BUTTON_MAIN,
   BUTTON_QUIET,
   ContractGate,
   ContractPanel,
   copyText,
   HelperShell,
   INK,
   MUTED,
   PURPLE,
   SOFT_PANEL,
   SECTION_TITLE as TITLE,
   WARN,
   CARD as WHITE_CARD
} from '@/app/follow-up/shared';
import { FOLLOW_UP_SAMPLE_CONTRACT } from '@/lib/followUpBoard';
import {
   addRecruit,
   checkRecruitLink,
   fetchRecruitBoard,
   fillRecruitText,
   FOLLOWERS,
   FOLLOWERS_NAME,
   LANG_NAME,
   lineProblem,
   LOOKS,
   moveRecruit,
   PLATFORM_NAME,
   PLATFORMS,
   RECRUIT_SAMPLE,
   type RecruitAnswer,
   type RecruitBoard,
   type RecruitFollowers,
   type RecruitLang,
   recruitLangs,
   type RecruitPerson,
   type RecruitPlatform,
   recruitProblem,
   recruitSent,
   type RecruitText,
   recruitTextFor,
   type RecruitTextKind,
   recruitToday,
   recruitWarned,
   SEARCH_WORDS,
   signRecruiterContract,
   STAGE_NAME,
   STAGES
} from '@/lib/recruitBoard';
import type { RootState } from '@/store/store';

/**
 * /recruit: "Find partners" for one person the team trusts (app_private.recruiters). Today = who answered, whose
 * follow-up is due, new people to write to. Find = add a page after looking at it. Everyone = where each one is.
 * We never send anything: they copy the text, write from their own inbox and tap "I sent it".
 * /recruit-preview (dev only): made-up people, taps change nothing on the server. ?contract=sign shows the first visit.
 */

type Tab = 'today' | 'find' | 'everyone' | 'contract';
const TABS: { id: Tab; label: string; icon: string }[] = [
   { id: 'today', label: 'Today', icon: 'calendar' },
   { id: 'find', label: 'Find', icon: 'look' },
   { id: 'everyone', label: 'Everyone', icon: 'contacts' },
   { id: 'contract', label: 'Contract', icon: 'papers' }
];

const SECTION_TITLE = `mt-6 px-1 ${TITLE}`;
const CARD = `mt-3 p-4 ${WHITE_CARD}`;
const NAME = `fu-title min-w-0 break-words text-[19px] leading-6 ${INK}`;
/** The text as it is sent. It can be pressed and held where copying does not work. */
const MESSAGE = `mt-3 select-text whitespace-pre-wrap break-words text-[15px] leading-[22px] ${INK} ${SOFT_PANEL}`;
const INPUT =
   'mt-1.5 block min-h-[48px] w-full rounded-[12px] border border-[#d9d2ee] bg-white px-3.5 py-2.5 text-[16px] font-normal leading-6 text-[#2f2540] placeholder:text-[#857799] focus:border-[#613def] focus:outline-none dark:border-[#3a3150] dark:bg-[#1b1626] dark:text-white';
const LABEL = 'block text-[15px] font-bold text-[#594d65] dark:text-[#d9cfe6]';
const QUIET_LINK =
   'inline-flex min-h-[44px] items-center text-left text-[14px] font-semibold text-[#5126cb] underline underline-offset-2 disabled:opacity-60 dark:text-[#b3a6ff]';

/** Does something on the server, then reads the list again. Throws nothing: a problem comes back as words. */
type Act = (work: () => Promise<RecruitAnswer>, local: (b: RecruitBoard) => RecruitBoard, saved?: string) => Promise<string | null>;

function MainButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
   return (
      <button
         type="button"
         onClick={onClick}
         disabled={disabled}
         className={clsx(BUTTON, disabled ? 'bg-[#e6e2ec] text-[#6b6078] dark:bg-[#2a2235] dark:text-[#a99cba]' : BUTTON_MAIN)}
      >
         {children}
      </button>
   );
}

function OpenPage({ person, label = 'Open page' }: { person: RecruitPerson; label?: string }) {
   return (
      <a href={person.link} target="_blank" rel="noopener noreferrer" className={clsx(BUTTON, BUTTON_QUIET)}>
         <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
         {label}
      </a>
   );
}

function Problem({ children }: { children: string | null }) {
   return children ? (
      <p role="alert" className={clsx('mt-2 text-[14px] font-semibold leading-5', WARN)}>
         {children}
      </p>
   ) : null;
}

function Shell(props: { children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
   return (
      <HelperShell
         title="Find partners"
         line="Find them and say hello"
         hippo={{ src: '/hippos/connect/hello.webp', width: 366, height: 480, place: 'right-9 top-1.5 w-[84px] min-[380px]:w-[104px]' }}
         {...props}
      />
   );
}

function CardHead({ person }: { person: RecruitPerson }) {
   return (
      <>
         <h3 className={NAME}>{person.name}</h3>
         <p className={clsx('mt-0.5 text-[14px] leading-5', MUTED)}>
            {PLATFORM_NAME[person.platform]}
            {person.followers === 'unknown' ? null : `, ${FOLLOWERS_NAME[person.followers]}`}
         </p>
         <p className={clsx('mt-1 break-words text-[15px] leading-5', INK)}>{person.why}</p>
      </>
   );
}

/** English or Taglish, for every text on the page. Only there when the team has texts in both. */
function LangSwitch({ langs, lang, onPick }: { langs: RecruitLang[]; lang: RecruitLang; onPick: (l: RecruitLang) => void }) {
   if (langs.length < 2) return null;
   return (
      <div role="group" aria-label="Language of the messages" className={clsx(WHITE_CARD, 'mt-3 flex items-center gap-1 p-1')}>
         <span className={clsx('min-w-0 flex-1 pl-3 text-[14px] font-semibold leading-5', MUTED)}>Write in</span>
         {langs.map((l) => (
            <button
               key={l}
               type="button"
               aria-pressed={l === lang}
               onClick={() => onPick(l)}
               className={clsx(
                  'fu-press min-h-[44px] rounded-[16px] px-5 text-[15px] font-bold',
                  l === lang ? clsx('text-white', PURPLE) : INK
               )}
            >
               {LANG_NAME[l]}
            </button>
         ))}
      </div>
   );
}

/** A word for the search box of another app: one tap copies it. */
function SearchWord({ word }: { word: string }) {
   const [copied, setCopied] = useState(false);
   useEffect(() => {
      if (!copied) return undefined;
      const timer = setTimeout(() => setCopied(false), 1600);
      return () => clearTimeout(timer);
   }, [copied]);
   return (
      <button
         type="button"
         onClick={() => void copyText(word).then(setCopied)}
         className={clsx('fu-press min-h-[44px] rounded-[14px] px-3.5 text-[15px] font-semibold', BUTTON_QUIET)}
      >
         {copied ? 'Copied' : word}
      </button>
   );
}

/** Copies a text; when the phone refuses, the text itself is on the card to press and hold. */
function CopyText({ text, disabled, onCopied }: { text: string; disabled?: boolean; onCopied?: () => void }) {
   const [state, setState] = useState<{ text: string; ok: boolean } | null>(null);
   const now = state?.text === text ? state : null;
   return (
      <button
         type="button"
         disabled={disabled}
         onClick={() =>
            void copyText(text).then((ok) => {
               setState({ text, ok });
               if (ok) onCopied?.();
            })
         }
         className={clsx(BUTTON, BUTTON_QUIET, 'disabled:opacity-60')}
      >
         {now ? (now.ok ? 'Copied' : 'Press and hold the text') : 'Copy'}
      </button>
   );
}

/** Writing to one person: the text, the personal line, copy, open their page, "I sent it". */
function WriteCard({
   person,
   text,
   me,
   act,
   onDoNotWrite
}: {
   person: RecruitPerson;
   text: RecruitText;
   me: string;
   act: Act;
   onDoNotWrite: () => void;
}) {
   const first = text.kind === 'first';
   const [line, setLine] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   const wrong = first ? lineProblem(line) : null;
   const full = fillRecruitText(text.body, person, me, line.trim() || '(your personal line)');

   const sent = async () => {
      if (wrong) {
         setProblem(wrong);
         return;
      }
      setBusy(true);
      setProblem(null);
      const why = await act(
         () => recruitSent(person.id, text.id, first ? line : null),
         (b) => ({
            ...b,
            first_today: b.first_today + (first ? 1 : 0),
            people: b.people.map((p) => (p.id === person.id ? { ...p, stage: 'contacted', followed_up: !first, next_on: null } : p))
         }),
         `You wrote to ${person.name}`
      );
      setProblem(why);
      setBusy(false);
   };

   return (
      <article className={CARD} aria-label={person.name}>
         <CardHead person={person} />
         {first ? (
            <label className={clsx(LABEL, 'mt-3')}>
               Your personal line
               <textarea
                  value={line}
                  onChange={(e) => {
                     setLine(e.target.value);
                     setProblem(null);
                  }}
                  rows={2}
                  maxLength={300}
                  placeholder="What did you like on their page?"
                  className={INPUT}
               />
            </label>
         ) : null}
         {first && line.trim().length >= 10 && wrong ? <Problem>{wrong}</Problem> : null}
         <p className={MESSAGE}>{full}</p>
         <div className="mt-3 flex gap-2">
            <CopyText text={full} disabled={!!wrong} />
            <OpenPage person={person} />
         </div>
         <div className="mt-2 flex">
            <MainButton onClick={() => void sent()} disabled={busy || !!wrong}>
               {busy ? 'Saving…' : 'I sent it'}
            </MainButton>
         </div>
         <Problem>{problem}</Problem>
         {first && wrong && !line ? (
            <p className={clsx('mt-2 text-[14px] leading-5', MUTED)}>Write your line first, then you can copy.</p>
         ) : null}
         <div className="mt-1">
            <button type="button" className={QUIET_LINK} onClick={onDoNotWrite}>
               Don’t write to them
            </button>
         </div>
      </article>
   );
}

function ReplyCard({
   person,
   details,
   me,
   act,
   onDoNotWrite
}: {
   person: RecruitPerson;
   details?: RecruitText;
   me: string;
   act: Act;
   onDoNotWrite: () => void;
}) {
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   const text = details ? fillRecruitText(details.body, person, me) : null;
   const give = async () => {
      setBusy(true);
      const why = await act(
         () => moveRecruit(person.id, 'handed_over'),
         (b) => ({ ...b, people: b.people.map((p) => (p.id === person.id ? { ...p, stage: 'handed_over' } : p)) }),
         `${person.name} is with the team now`
      );
      setProblem(why);
      setBusy(false);
   };
   return (
      <article className={CARD} aria-label={person.name}>
         <CardHead person={person} />
         {text ? (
            <>
               <p className={MESSAGE}>{text}</p>
               <p className={clsx('mt-2 text-[14px] leading-5', MUTED)}>If they ask about pay: “Our team agrees it with you.”</p>
            </>
         ) : null}
         <div className="mt-3 flex gap-2">
            {text ? <CopyText text={text} /> : null}
            <OpenPage person={person} />
         </div>
         <div className="mt-2 flex">
            <MainButton onClick={() => void give()} disabled={busy}>
               {busy ? 'Saving…' : 'Interested: give to the team'}
            </MainButton>
         </div>
         <Problem>{problem}</Problem>
         <button type="button" className={QUIET_LINK} onClick={onDoNotWrite}>
            Not a fit, or they said no
         </button>
      </article>
   );
}

/** Before somebody is taken off for good: why, or not at all. */
function TakeOff({ person, act, onClose }: { person: RecruitPerson; act: Act; onClose: () => void }) {
   const [problem, setProblem] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const off = async (to: 'not_a_fit' | 'do_not_write') => {
      setBusy(true);
      const why = await act(
         () => moveRecruit(person.id, to),
         (b) => ({ ...b, people: b.people.filter((p) => p.id !== person.id) })
      );
      setBusy(false);
      setProblem(why);
   };
   return (
      <article className={CARD} aria-label={person.name}>
         <h3 className={NAME}>Take {person.name} off the list?</h3>
         <p className={clsx('mt-1 text-[14px] leading-5', MUTED)}>We delete what we saved about them. Nobody can add this page again.</p>
         <div className="mt-3 flex gap-2">
            <button type="button" disabled={busy} className={clsx(BUTTON, BUTTON_QUIET)} onClick={() => void off('not_a_fit')}>
               Not a fit
            </button>
            <button type="button" disabled={busy} className={clsx(BUTTON, BUTTON_QUIET)} onClick={() => void off('do_not_write')}>
               They said no
            </button>
         </div>
         <Problem>{problem}</Problem>
         <button type="button" className={QUIET_LINK} onClick={onClose}>
            Keep them
         </button>
      </article>
   );
}

function Warned({ board, act }: { board: RecruitBoard; act: Act }) {
   const [open, setOpen] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   const stop = async (platform: RecruitPlatform) => {
      const why = await act(
         () => recruitWarned(platform),
         (b) => ({ ...b, stopped_today: [...b.stopped_today, platform] })
      );
      setProblem(why);
      if (!why) setOpen(false);
   };
   return (
      <section className="mt-6">
         {board.stopped_today.length ? (
            <p className={clsx(SOFT_PANEL, 'text-[15px] font-semibold leading-[22px]', WARN)}>
               No more writing on {board.stopped_today.map((p) => PLATFORM_NAME[p]).join(' and ')} today. The team can see it.
            </p>
         ) : null}
         {open ? (
            <div className={CARD}>
               <h3 className={NAME}>Where did you get a warning?</h3>
               <p className={clsx('mt-1 text-[14px] leading-5', MUTED)}>We stop there until tomorrow, so your account stays safe.</p>
               <div className="mt-3 grid grid-cols-2 gap-2">
                  {PLATFORMS.filter((p) => !board.stopped_today.includes(p)).map((p) => (
                     <button key={p} type="button" className={clsx(BUTTON, BUTTON_QUIET)} onClick={() => void stop(p)}>
                        {PLATFORM_NAME[p]}
                     </button>
                  ))}
               </div>
               <Problem>{problem}</Problem>
               <button type="button" className={QUIET_LINK} onClick={() => setOpen(false)}>
                  No warning
               </button>
            </div>
         ) : (
            <button type="button" className={QUIET_LINK} onClick={() => setOpen(true)}>
               I got a warning from Facebook or another app
            </button>
         )}
      </section>
   );
}

function Today({
   board,
   act,
   onFind,
   lang,
   onLang
}: {
   board: RecruitBoard;
   act: Act;
   onFind: () => void;
   lang: RecruitLang;
   onLang: (l: RecruitLang) => void;
}) {
   const [off, setOff] = useState<string | null>(null);
   const { replies, due, fresh, left } = recruitToday(board);
   const text = (kind: RecruitTextKind) => recruitTextFor(board.texts, kind, lang);
   const first = text('first');
   const again = text('follow_up');
   const nothing = !replies.length && !due.length && !fresh.length;
   const waiting = board.people.filter((p) => p.stage === 'checked').length;

   const headline = replies.length
      ? `${replies.length} ${replies.length === 1 ? 'reply' : 'replies'} waiting`
      : due.length
        ? `${due.length} to write to again`
        : fresh.length
          ? `${fresh.length} new to write to`
          : left === 0
            ? 'All done for today'
            : 'Nobody to write to';

   const row = (p: RecruitPerson, card: ReactNode) =>
      off === p.id ? <TakeOff key={p.id} person={p} act={act} onClose={() => setOff(null)} /> : <div key={p.id}>{card}</div>;

   return (
      <>
         <section aria-label="Today" className={clsx(WHITE_CARD, 'mt-3 flex items-center gap-3.5 px-4 py-3.5')}>
            <Ring done={Math.min(board.first_today, board.cap)} total={board.cap} />
            <div className="min-w-0">
               <p className={clsx('fu-title text-[22px] leading-7', INK)}>{headline}</p>
               <p className={clsx('text-[15px] leading-5', MUTED)}>
                  {left === 0 ? `You wrote to ${board.first_today} new people today` : `You can write to ${left} new people today`}
               </p>
            </div>
         </section>
         {nothing ? null : <LangSwitch langs={recruitLangs(board.texts)} lang={lang} onPick={onLang} />}
         {!first || !again ? (
            <p className={clsx(SOFT_PANEL, 'mt-3 text-[15px] leading-[22px]', INK)}>
               The team is still working on the texts. You can already add people.
            </p>
         ) : null}
         {replies.length ? <h2 className={SECTION_TITLE}>Replies to answer</h2> : null}
         {replies.map((p) =>
            row(p, <ReplyCard person={p} details={text('details')} me={board.me} act={act} onDoNotWrite={() => setOff(p.id)} />)
         )}
         {due.length && again ? <h2 className={SECTION_TITLE}>Write once more</h2> : null}
         {again
            ? due.map((p) => row(p, <WriteCard person={p} text={again} me={board.me} act={act} onDoNotWrite={() => setOff(p.id)} />))
            : null}
         {fresh.length && first ? <h2 className={SECTION_TITLE}>New people to write to</h2> : null}
         {first
            ? fresh.map((p) => row(p, <WriteCard person={p} text={first} me={board.me} act={act} onDoNotWrite={() => setOff(p.id)} />))
            : null}
         {nothing ? (
            <div className={clsx(CARD, 'flex flex-col items-center py-7 text-center')}>
               <Clay name="look" size={64} />
               <p className={clsx('mt-3 text-[16px] leading-[22px]', INK)}>
                  {left === 0
                     ? waiting
                        ? `${waiting} more ${waiting === 1 ? 'is' : 'are'} ready for tomorrow.`
                        : 'Add a few people for tomorrow.'
                     : 'Add five people, then write to them.'}
               </p>
               <div className="mt-4 flex w-full">
                  <MainButton onClick={onFind}>Add a person</MainButton>
               </div>
            </div>
         ) : null}
         <Warned board={board} act={act} />
      </>
   );
}

function Find({ act, sample }: { act: Act; sample: boolean }) {
   const [link, setLink] = useState('');
   const [name, setName] = useState('');
   const [why, setWhy] = useState('');
   const [followers, setFollowers] = useState<RecruitFollowers>('unknown');
   const [looks, setLooks] = useState<string[]>([]);
   const [known, setKnown] = useState<{ link: string; ok: boolean; words: string } | null>(null);
   const [problem, setProblem] = useState<string | null>(null);
   const [saved, setSaved] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const said = known?.link === link.trim() ? known : null;

   const look = async () => {
      const v = link.trim();
      if (!v || said || sample) return;
      try {
         const a = await checkRecruitLink(v);
         setKnown({ link: v, ok: a.ok, words: a.ok ? 'New: nobody has written to them' : recruitProblem(a.why) });
      } catch {
         // Saving checks it again and says what is wrong.
      }
   };

   const save = async () => {
      setSaved(null);
      const missing = !link.trim()
         ? 'link'
         : name.trim().length < 2
           ? 'name'
           : why.trim().length < 5
             ? 'reason'
             : looks.length < LOOKS.length
               ? 'checks'
               : null;
      if (missing) {
         setProblem(recruitProblem(missing));
         return;
      }
      setBusy(true);
      setProblem(null);
      const wrong = await act(
         () => addRecruit({ link: link.trim(), name, why, followers }),
         (b) => ({
            ...b,
            people: [
               ...b.people,
               {
                  ...RECRUIT_SAMPLE.people[2],
                  id: `new-${b.people.length}`,
                  name: name.trim(),
                  why: why.trim(),
                  followers,
                  stage: 'checked'
               }
            ]
         })
      );
      setBusy(false);
      if (wrong) {
         setProblem(wrong);
         return;
      }
      setSaved(name.trim());
      setLink('');
      setName('');
      setWhy('');
      setFollowers('unknown');
      setLooks([]);
      setKnown(null);
   };

   return (
      <>
         <h2 className={SECTION_TITLE}>Words to search for</h2>
         <div className={CARD}>
            <p className={clsx('text-[14px] leading-5', MUTED)}>
               Tap one to copy it, then paste it in the search of Facebook, TikTok or YouTube.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
               {SEARCH_WORDS.map((w) => (
                  <li key={w}>
                     <SearchWord word={w} />
                  </li>
               ))}
            </ul>
         </div>
         <h2 className={SECTION_TITLE}>Add a person</h2>
         <form
            // The server reads "facebook.com/page" too; the phone's own check would refuse it without https://.
            noValidate
            className={CARD}
            onSubmit={(e) => {
               e.preventDefault();
               void save();
            }}
         >
            <label className={LABEL}>
               Link of their page
               <input
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={link}
                  onChange={(e) => {
                     setLink(e.target.value);
                     setProblem(null);
                     setSaved(null);
                  }}
                  onBlur={() => void look()}
                  placeholder="facebook.com/…"
                  maxLength={300}
                  className={INPUT}
               />
            </label>
            {said ? (
               <p className={clsx('mt-2 text-[14px] font-semibold leading-5', said.ok ? 'text-emerald-700 dark:text-emerald-300' : WARN)}>
                  {said.words}
               </p>
            ) : null}
            <label className={clsx(LABEL, 'mt-4')}>
               Name of the page
               <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={INPUT} />
            </label>
            <label className={clsx(LABEL, 'mt-4')}>
               Followers
               <select value={followers} onChange={(e) => setFollowers(e.target.value as RecruitFollowers)} className={INPUT}>
                  {FOLLOWERS.map((f) => (
                     <option key={f} value={f}>
                        {FOLLOWERS_NAME[f]}
                     </option>
                  ))}
               </select>
            </label>
            <label className={clsx(LABEL, 'mt-4')}>
               Why they fit
               <textarea
                  rows={2}
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  maxLength={300}
                  placeholder="Weekly budgeting videos for BPO workers"
                  className={INPUT}
               />
            </label>
            <fieldset className={clsx(SOFT_PANEL, 'mt-4')}>
               <legend className="sr-only">Look before you write</legend>
               <p aria-hidden className={LABEL}>
                  Look before you write
               </p>
               {LOOKS.map((l) => (
                  <label
                     key={l}
                     className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] leading-[21px] text-[#2f2540] dark:text-[#e6def2]"
                  >
                     <input
                        type="checkbox"
                        checked={looks.includes(l)}
                        onChange={(e) => {
                           setLooks((was) => (e.target.checked ? [...was, l] : was.filter((x) => x !== l)));
                           setProblem(null);
                        }}
                        className="h-6 w-6 shrink-0 accent-[#613def]"
                     />
                     {l}
                  </label>
               ))}
            </fieldset>
            <Problem>{problem}</Problem>
            <button type="submit" disabled={busy} className={clsx(BUTTON, BUTTON_MAIN, 'mt-4 w-full disabled:opacity-60')}>
               {busy ? 'Saving…' : 'Save'}
            </button>
            {saved ? (
               <p role="status" className="mt-3 flex items-center gap-2 text-[15px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <Check className="h-5 w-5 shrink-0" aria-hidden />
                  {saved} is saved. You find them under Today.
               </p>
            ) : null}
         </form>
      </>
   );
}

function Everyone({ board, act }: { board: RecruitBoard; act: Act }) {
   const [problem, setProblem] = useState<string | null>(null);
   const replied = async (p: RecruitPerson) =>
      setProblem(
         await act(
            () => moveRecruit(p.id, 'replied'),
            (b) => ({ ...b, people: b.people.map((x) => (x.id === p.id ? { ...x, stage: 'replied', next_on: null } : x)) }),
            `${p.name} is under Today now`
         )
      );
   if (!board.people.length)
      return (
         <div className={clsx(CARD, 'flex flex-col items-center py-7 text-center')}>
            <Clay name="contacts" size={64} />
            <p className={clsx('fu-title mt-3 text-[18px] leading-6', INK)}>Nobody here yet</p>
            <p className={clsx('mt-1 text-[15px] leading-5', MUTED)}>Add someone under Find.</p>
         </div>
      );
   return (
      <>
         <Problem>{problem}</Problem>
         {STAGES.map((stage) => {
            const people = board.people.filter((p) => p.stage === stage);
            if (!people.length) return null;
            return (
               <section key={stage} aria-label={STAGE_NAME[stage]}>
                  <h2 className={SECTION_TITLE}>
                     {STAGE_NAME[stage]} ({people.length})
                  </h2>
                  <ul className={clsx(WHITE_CARD, 'mt-3 overflow-hidden')}>
                     {people.map((p, i) => (
                        <li key={p.id} className={clsx('px-4 py-3', i > 0 && 'border-t border-[#ece9f1] dark:border-[#2c2439]')}>
                           <a
                              href={p.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={clsx(NAME, 'inline-flex min-h-[44px] items-center underline underline-offset-2')}
                           >
                              {p.name}
                           </a>
                           <p className={clsx('text-[14px] leading-5', MUTED)}>{PLATFORM_NAME[p.platform]}</p>
                           {stage === 'contacted' || stage === 'no_reply' ? (
                              <button type="button" className={clsx(BUTTON, BUTTON_QUIET, 'mt-2 w-full')} onClick={() => void replied(p)}>
                                 They replied
                              </button>
                           ) : null}
                        </li>
                     ))}
                  </ul>
               </section>
            );
         })}
      </>
   );
}

/** The language they wrote in last time. Some in-app browsers refuse storage: then it is English again. */
const LANG_KEY = 'recruit-lang';
function savedLang(): RecruitLang {
   try {
      return window.localStorage.getItem(LANG_KEY) === 'fil' ? 'fil' : 'en';
   } catch {
      return 'en';
   }
}
function keepLang(l: RecruitLang): void {
   try {
      window.localStorage.setItem(LANG_KEY, l);
   } catch {
      // Not kept: they pick it again next time.
   }
}

export default function RecruitPage({ sample = false }: { sample?: boolean }) {
   const [params, setParams] = useSearchParams();
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const [local, setLocal] = useState<RecruitBoard>(() => {
      const unsigned = params.get('contract') === 'sign';
      return {
         ...RECRUIT_SAMPLE,
         contract_needed: unsigned,
         contract: unsigned
            ? { ...FOLLOW_UP_SAMPLE_CONTRACT, signed: false, signed_name: null, signed_at: null }
            : FOLLOW_UP_SAMPLE_CONTRACT
      };
   });
   const saved = useSavedNote();
   const [asksFor, setAsksFor] = useState<RecruitLang>(savedLang);
   const setLang = (l: RecruitLang) => {
      setAsksFor(l);
      keepLang(l);
   };
   const query = useQuery({
      queryKey: ['recruit-board', userId ?? 'none'],
      queryFn: fetchRecruitBoard,
      enabled: !sample,
      staleTime: 30_000
   });
   const board = sample ? local : query.data;
   const asked = params.get('tab');
   const tab: Tab = TABS.find((t) => t.id === asked)?.id ?? 'today';
   const setTab = (id: Tab) => {
      const next = new URLSearchParams(params);
      next.set('tab', id);
      setParams(next, { replace: true });
   };

   const act: Act = async (work, change, words) => {
      if (sample) {
         setLocal(change);
         if (words) saved.show('note', 'Saved', words);
         return null;
      }
      try {
         const a = await work();
         if (!a.ok) {
            // The list on the phone is old: read it again, the words say what happened.
            if (a.why === 'not_now' || a.why === 'gone') void query.refetch();
            return recruitProblem(a.why);
         }
         await query.refetch();
         if (words) saved.show('note', 'Saved', words);
         return null;
      } catch {
         return recruitProblem(null);
      }
   };

   if (!board) {
      return (
         <Shell>
            <div className={clsx(CARD, 'text-center')}>
               {query.isError ? (
                  <>
                     <p className="text-[16px] font-semibold text-[#2f2540] dark:text-[#e6def2]">The page did not load</p>
                     <div className="mt-3 flex">
                        <MainButton onClick={() => void query.refetch()}>Try again</MainButton>
                     </div>
                  </>
               ) : (
                  <p className={MUTED}>Loading…</p>
               )}
            </div>
         </Shell>
      );
   }

   if (!board.allowed) {
      return (
         <Shell>
            <div className={clsx(CARD, 'text-center')}>
               <p className="text-[17px] font-bold text-[#2f2540] dark:text-[#e6def2]">
                  {board.waiting ? 'Your page is almost ready' : 'This page is for our team'}
               </p>
               <p className={clsx('mt-1 text-[15px] leading-[22px]', MUTED)}>
                  {board.waiting ? 'The team is still setting it up. We tell you when you can start.' : 'Want to be a partner yourself?'}
               </p>
               {board.waiting ? null : (
                  <Link to="/creator" className={QUIET_LINK}>
                     See how it works
                  </Link>
               )}
            </div>
         </Shell>
      );
   }

   if (board.contract_needed) {
      return (
         <Shell>
            {board.contract ? (
               <ContractGate
                  contract={board.contract}
                  onChanged={() => void query.refetch()}
                  onSign={async (name) => {
                     if (sample) {
                        setLocal((b) => ({
                           ...b,
                           contract_needed: false,
                           contract: { ...FOLLOW_UP_SAMPLE_CONTRACT, signed: true, signed_name: name, signed_at: new Date().toISOString() }
                        }));
                        return;
                     }
                     await signRecruiterContract(board.contract!, name);
                     await query.refetch();
                  }}
               />
            ) : (
               <p className={clsx(CARD, WARN)}>The contract did not load. Refresh the page.</p>
            )}
         </Shell>
      );
   }

   const tabs = TABS.filter((t) => t.id !== 'contract' || board.contract);
   return (
      <Shell onRefresh={sample ? undefined : () => void query.refetch()} refreshing={query.isFetching}>
         <nav
            aria-label="Pages"
            className={clsx(WHITE_CARD, 'relative grid px-1 pb-2 pt-2.5')}
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
         >
            {tabs.map((t) => (
               <button
                  key={t.id}
                  type="button"
                  aria-current={tab === t.id ? 'page' : undefined}
                  onClick={() => setTab(t.id)}
                  className={clsx(
                     'fu-press flex min-h-[60px] min-w-0 flex-col items-center gap-1 px-0.5 text-[14px] font-bold leading-4',
                     tab === t.id ? INK : MUTED
                  )}
               >
                  <Clay name={t.icon} size={32} className={clsx(tab === t.id && 'fu-hop')} />
                  {t.label}
               </button>
            ))}
            <span
               aria-hidden
               className="fu-line pointer-events-none absolute bottom-1 left-1 h-1"
               style={{
                  width: `calc((100% - 8px) / ${tabs.length})`,
                  transform: `translateX(${
                     Math.max(
                        0,
                        tabs.findIndex((t) => t.id === tab)
                     ) * 100
                  }%)`
               }}
            >
               <span className={clsx('mx-auto block h-1 w-9 rounded-full', PURPLE)} />
            </span>
         </nav>
         {tab === 'today' ? <Today board={board} act={act} onFind={() => setTab('find')} lang={asksFor} onLang={setLang} /> : null}
         {tab === 'find' ? <Find act={act} sample={sample} /> : null}
         {tab === 'everyone' ? <Everyone board={board} act={act} /> : null}
         {tab === 'contract' && board.contract ? <ContractPanel contract={board.contract} /> : null}
         <SavedCard note={saved.note} />
      </Shell>
   );
}
