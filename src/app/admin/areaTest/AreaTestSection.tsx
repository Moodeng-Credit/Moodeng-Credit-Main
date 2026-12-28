'use client';

import { useState } from 'react';

import { Link } from 'react-router-dom';

import { loadAreaTest } from '@/app/admin/areaTest/areaTestApi';
import { ANSWER_WORD, type AreaAnswer, type AreaPerson, countAreaTest, differenceLine, STEP_WORD } from '@/app/admin/areaTest/areaTestModel';
import { errorMessage, FOCUS, TAP } from '@/app/admin/requestLook';

// Approvals → AI rules, on top: the test "one answer per area" beside today's rules (George, 2026-12-28). It only shows.
// Asked for on a tap: it reads every waiting person's whole checklist (a few seconds of the database).

type State =
   | { kind: 'idle' | 'loading' | 'missing' }
   | { kind: 'error'; text: string }
   | { kind: 'ready'; people: AreaPerson[] };

// Never the colour alone: every chip also says the word.
const CHIP: Record<AreaAnswer, string> = {
   fine: 'border-[#2f6b4f] text-[#8fe3b5]',
   missing: 'border-[#8a6a1f] text-[#ffd479]',
   ours: 'border-[#4a4aa8] text-[#c3c3ff]',
   odd: 'border-[#8a3f6b] text-[#ff9ecb]',
   no: 'border-[#9b2c2c] bg-[#3a0f18] text-[#ffb0b0]',
   reading: 'border-[#3a2a5c] text-[#a89bb8]',
   later: 'border-[#3a2a5c] text-[#a89bb8]'
};
const BOX = 'rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4';
const PILL = `rounded-full px-4 text-sm font-black ${TAP} ${FOCUS}`;

function Person({ p }: { p: AreaPerson }) {
   const line = differenceLine(p);
   return (
      <li className="rounded-xl border border-[#2a1453] bg-[#150730] p-3" data-testid="area-test-person">
         <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link className="text-[15px] font-black text-white underline decoration-[#5b3aa8] underline-offset-2" to={`/admin/user/${p.userId}`}>
               {p.name}
            </Link>
            {p.score === null ? null : <span className="text-[13px] text-[#a89bb8]">score {p.score} of 100</span>}
            <span
               className={`rounded-full px-2.5 py-0.5 text-[12px] font-black ${p.differs ? 'bg-[#ffd479] text-[#1c0a3a]' : 'bg-[#241044] text-[#a89bb8]'}`}
            >
               {p.differs ? 'Different' : 'Same step'}
            </span>
         </div>
         <dl className="mt-2 grid gap-x-3 gap-y-1.5 text-[13px] sm:grid-cols-[5.5rem_1fr]">
            <dt className="font-semibold text-[#a89bb8]">Today</dt>
            <dd className="text-[#d9cfe8]">
               <b className="text-white">{STEP_WORD[p.today]}.</b> {p.todayText}
            </dd>
            <dt className="font-semibold text-[#a89bb8]">By area</dt>
            <dd className="text-[#d9cfe8]">
               <b className="text-white">{STEP_WORD[p.next]}.</b> {p.nextText}
            </dd>
         </dl>
         {line ? <p className="mt-2 text-[13px] font-semibold text-[#ffd479]">{line}</p> : null}
         <ul aria-label="Each area's answer" className="mt-2 flex flex-wrap gap-1.5">
            {p.areas.map((a) => (
               <li className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${CHIP[a.answer]}`} key={a.key}>
                  {a.label}: {ANSWER_WORD[a.answer]}
               </li>
            ))}
         </ul>
         <details className="mt-2 text-[13px]">
            <summary className={`cursor-pointer font-semibold text-[#b99cff] ${FOCUS}`}>Why, area by area</summary>
            <ul className="mt-1.5 space-y-1 text-[#d9cfe8]">
               {p.areas.map((a) => (
                  <li key={a.key}>
                     <b className="text-white">{a.label}</b> ({ANSWER_WORD[a.answer]}): {a.why}
                     {a.also ? <span className="text-[#ff9ecb]"> Also odd: {a.also}</span> : null}
                  </li>
               ))}
            </ul>
         </details>
         {p.notCounted.length ? (
            <p className="mt-2 text-[13px] text-[#a89bb8]">
               Stops them today, but fits no area, so it is not counted here: <span className="text-[#d9cfe8]">{p.notCounted.join('; ')}</span>
            </p>
         ) : null}
      </li>
   );
}

export default function AreaTestSection({ load = loadAreaTest }: { load?: () => Promise<AreaPerson[] | null> }) {
   const [state, setState] = useState<State>({ kind: 'idle' });
   const [all, setAll] = useState(false);

   const run = () => {
      setState({ kind: 'loading' });
      load()
         .then((people) => setState(people ? { kind: 'ready', people } : { kind: 'missing' }))
         .catch((err) => setState({ kind: 'error', text: `The test did not load: ${errorMessage(err)}. Try again in a minute.` }));
   };

   const count = state.kind === 'ready' ? countAreaTest(state.people) : null;
   const shown = state.kind === 'ready' ? state.people.filter((p) => all || p.differs) : [];
   return (
      <div className={BOX} data-testid="area-test">
         <h3 className="text-[17px] font-black text-white">Test: one answer per area</h3>
         <p className="mt-1 max-w-3xl text-[13px] text-[#a89bb8]">
            Only a test. Nothing here changes what happens to a borrower. Today many rules can each stop someone on their own. Here every
            area (who they are, job, pay, money history, betting, other loans, bills) gets one answer, and there is one order for
            everybody: a no wins, then we ask for what is missing, then a person looks at what is odd, and when all is fine it is a loan
            without a call.
         </p>
         <button className={`mt-3 bg-[#8336f0] text-white disabled:opacity-60 ${PILL}`} disabled={state.kind === 'loading'} onClick={run} type="button">
            {state.kind === 'loading' ? 'Reading everyone’s papers' : state.kind === 'ready' ? 'Run it again' : 'Run the test'}
         </button>
         {state.kind === 'idle' ? <p className="mt-2 text-[13px] text-[#a89bb8]">It takes a few seconds: it reads the papers of everyone who waits.</p> : null}
         {state.kind === 'missing' ? (
            <p className="mt-3 text-[13px] font-semibold text-[#ffd479]" role="status">
               The database does not have the test yet. It will be here in a few minutes.
            </p>
         ) : null}
         {state.kind === 'error' ? (
            <p className="mt-3 text-sm font-bold text-red-300" role="alert">
               {state.text}
            </p>
         ) : null}

         {count ? (
            <div className="mt-4 space-y-3" role="status">
               <p className="text-[15px] font-semibold text-white">
                  {count.people === 0
                     ? 'Nobody waits for our yes or no right now.'
                     : `${count.people} ${count.people === 1 ? 'person waits' : 'people wait'} for our yes or no. For ${count.differ} of them the two ways give a different next step.`}
               </p>
               {count.kinds.length ? (
                  <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-[#d9cfe8]">
                     {count.kinds.map((k) => (
                        <li key={k.line}>
                           <b className="text-white">{k.count}:</b> {k.line}
                        </li>
                     ))}
                  </ul>
               ) : null}
               {count.notCounted.length ? (
                  <p className="text-[13px] text-[#a89bb8]">
                     Warnings that stop people today and fit no area:{' '}
                     <span className="text-[#d9cfe8]">{count.notCounted.map((n) => `${n.words} (${n.count})`).join('; ')}</span>
                  </p>
               ) : null}
               {count.people ? (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Who to show">
                     <button aria-pressed={!all} className={`${PILL} ${all ? 'bg-[#241044] text-[#a89bb8]' : 'bg-[#8336f0] text-white'}`} onClick={() => setAll(false)} type="button">
                        Different <span className="opacity-70">({count.differ})</span>
                     </button>
                     <button aria-pressed={all} className={`${PILL} ${all ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`} onClick={() => setAll(true)} type="button">
                        Everyone <span className="opacity-70">({count.people})</span>
                     </button>
                  </div>
               ) : null}
               {count.people && shown.length === 0 ? <p className="text-[13px] text-[#a89bb8]">For everyone the two ways give the same next step.</p> : null}
               <ul className="space-y-2">
                  {shown.map((p) => (
                     <Person key={p.userId} p={p} />
                  ))}
               </ul>
            </div>
         ) : null}
      </div>
   );
}
