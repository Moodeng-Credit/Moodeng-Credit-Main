'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
   answerNoteLines,
   FIT_LABEL,
   parseVideoAnswers,
   readsState,
   type TeamAnswer,
   type TeamVideoAnswers,
   videoAnswersLine
} from '@/app/admin/videoAnswersModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The surprise video questions, for the team (switch video_questions): each clip next to its question, what the
// paper says, and the AI's notes in English. The AI only takes notes; a person watches and decides. "Answers fit" and
// "Ask on a call" are a note for the team: they approve and reject nobody. On the person page and the call sheet.

const rpc = async (fn: string, args: Record<string, unknown>) => {
   const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
   if (error) throw new Error(error.message);
   return data as unknown;
};

/** A link to one clip, good for an hour. The team's sign-in is what opens it (bucket rule: admins only). */
const openClip = async (path: string): Promise<string | null> => {
   const { data }: { data: { signedUrl: string } | null } = await getSupabaseBrowserClient()
      .storage.from('video-answers')
      .createSignedUrl(path, 3600);
   return data?.signedUrl ?? null;
};

const FIT_STYLE = {
   fits: 'bg-[#123222] text-[#7ee2a0]',
   differs: 'bg-[#3a2a10] text-[#ffd79a]',
   cant_tell: 'bg-[#2a1453] text-[#cdbff0]'
} as const;

function Clip({ answer }: { answer: TeamAnswer }) {
   const [url, setUrl] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   if (!answer.path) return null;
   if (url) return <video autoPlay className="max-h-[380px] w-full rounded-xl bg-black object-contain" controls playsInline src={url} />;
   return (
      <div>
         <button
            className="rounded-xl bg-[#6b55f7] px-4 py-2.5 text-sm font-bold text-white hover:brightness-110 disabled:opacity-60"
            disabled={busy}
            onClick={() => {
               setBusy(true);
               setError(null);
               void openClip(answer.path as string).then((opened) => {
                  setBusy(false);
                  if (opened) setUrl(opened);
                  else setError('Could not open this clip. Try again.');
               });
            }}
            type="button"
         >
            ▶️ Watch{answer.seconds ? ` (${answer.seconds}s)` : ''}
         </button>
         {error ? <p className="mt-1 text-xs text-[#ff9d9d]">{error}</p> : null}
      </div>
   );
}

function Answer({ answer, reading }: { answer: TeamAnswer; reading: boolean }) {
   const [original, setOriginal] = useState(false);
   const notes = answerNoteLines(answer);
   return (
      <li className="space-y-2 rounded-2xl border border-[#2a1453] bg-[#14062b] p-4">
         <p className="text-sm font-bold text-white">
            {answer.n}. {answer.question}
         </p>
         {answer.savedAt ? (
            <>
               <Clip answer={answer} />
               {/* Typed: their words until the AI has put them in English. */}
               {answer.typed && !answer.read?.english ? <p className="text-sm text-[#e8dfff]">💬 “{answer.typed}”</p> : null}
               {answer.read && (answer.read.english || answer.via !== 'typed') ? (
                  <>
                     <p className="text-sm text-[#e8dfff]">
                        💬{' '}
                        {answer.read.english ? `“${original ? answer.read.transcript : answer.read.english}”` : 'Nothing could be heard.'}
                     </p>
                     {answer.read.english && answer.read.transcript && answer.read.transcript !== answer.read.english ? (
                        <button
                           className="text-xs font-semibold text-[#b4a6ff] underline"
                           onClick={() => setOriginal((v) => !v)}
                           type="button"
                        >
                           {original ? 'Show in English' : 'Show in their own words'}
                        </button>
                     ) : null}
                  </>
               ) : reading || answer.via !== 'typed' ? (
                  <p className="text-sm text-[#cdbff0]">
                     {reading
                        ? answer.via === 'typed'
                           ? 'The AI is putting this in English…'
                           : 'The AI is writing down what they said…'
                        : 'The AI could not read this clip. Please watch it.'}
                  </p>
               ) : null}
            </>
         ) : (
            <p className="text-sm text-[#cdbff0]">Not answered yet.</p>
         )}
         <p className="text-xs leading-5 text-[#bdb0dc]">📄 {answer.paper}</p>
         {answer.read ? (
            <p className={`inline-block rounded-lg px-2.5 py-1 text-xs font-semibold ${FIT_STYLE[answer.read.fit]}`}>
               {FIT_LABEL[answer.read.fit]}
               {answer.read.why ? `: ${answer.read.why}` : ''}
            </p>
         ) : null}
         {notes.length ? <p className="text-xs text-[#ffd79a]">👀 {notes.join(' · ')}</p> : null}
      </li>
   );
}

const askAgain = async (set: string) => {
   const { data, error }: { data: { ok?: boolean } | null; error: unknown } = await getSupabaseBrowserClient().functions.invoke(
      'check-loan-input',
      { body: { kind: 'video_q_reread', set } }
   );
   if (error || !data?.ok) throw new Error('reread');
};
/** While the AI is at it: look again this often, this many times. */
const LOOK_EVERY_MS = 12_000;
const LOOKS = 20;

export default function VideoAnswersBlock({ userId }: { userId: string }) {
   const [data, setData] = useState<TeamVideoAnswers | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   // Asked again just now (by itself when the page opens, or with the button).
   const [asked, setAsked] = useState(false);
   const askedItself = useRef(false);
   const [looks, setLooks] = useState(0);
   const box = useRef<HTMLElement>(null);
   const load = useCallback(async () => {
      try {
         setData(parseVideoAnswers(await rpc('admin_video_answers', { p_user_id: userId })));
         setError(null);
      } catch {
         // The table is not there yet, or the line dropped: no block, the rest of the page is fine.
         setData(null);
      }
   }, [userId]);
   useEffect(() => {
      void load();
   }, [load]);

   const state = data ? readsState(data, Date.now()) : 'done';
   const setId = data?.set?.id;
   // The AI was too busy when the answers came in: ask it again when someone opens the page, once.
   useEffect(() => {
      if (state !== 'ask' || !setId || askedItself.current) return;
      askedItself.current = true;
      void askAgain(setId).then(
         () => setAsked(true),
         () => undefined
      );
   }, [state, setId]);
   const reading = state !== 'done' && (state === 'reading' || asked) && looks < LOOKS;
   useEffect(() => {
      if (!reading) return;
      const timer = window.setTimeout(() => void load().then(() => setLooks((n) => n + 1)), LOOK_EVERY_MS);
      return () => window.clearTimeout(timer);
   }, [reading, looks, load]);

   // From the Telegram card's "Watch the clips" link.
   const there = Boolean(data);
   useEffect(() => {
      if (there && window.location.hash === '#video-answers') box.current?.scrollIntoView({ block: 'start' });
   }, [there]);

   if (!data || (!data.on && !data.set)) return null;
   const { set, answers } = data;
   const run = (work: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      void work()
         .then(() => load())
         .catch(() => setError('That did not work. Try again.'))
         .finally(() => setBusy(false));
   };
   return (
      <section
         className="ph-no-capture space-y-3 rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-white"
         data-clarity-mask="true"
         id="video-answers"
         ref={box}
      >
         <div>
            <h2 className="text-base font-black">🎥 Video answers</h2>
            <p className="text-sm text-[#cdbff0]">{videoAnswersLine(data)}</p>
         </div>
         {set && set.status !== 'waived' && answers.some((a) => a.savedAt) ? (
            <ol className="space-y-3">
               {answers.map((a) => (
                  <Answer answer={a} key={a.n} reading={reading} />
               ))}
            </ol>
         ) : null}
         {set?.status === 'sent' ? (
            <div className="flex flex-wrap items-center gap-2">
               {(['ok', 'call'] as const).map((d) => (
                  <button
                     aria-pressed={set.decision === d}
                     className={`rounded-xl px-4 py-2.5 text-sm font-bold disabled:opacity-60 ${
                        set.decision === d ? 'bg-[#6b55f7] text-white' : 'bg-[#2a1453] text-[#e8dfff] hover:brightness-125'
                     }`}
                     disabled={busy}
                     key={d}
                     onClick={() => run(() => rpc('admin_video_answers_decide', { p_set: set.id, p_decision: d }))}
                     type="button"
                  >
                     {d === 'ok' ? '✅ Answers fit' : '📞 Ask on a call'}
                  </button>
               ))}
               {state !== 'done' && !reading ? (
                  <button
                     className="rounded-xl px-3 py-2.5 text-sm font-semibold text-[#b4a6ff] underline disabled:opacity-60"
                     disabled={busy}
                     onClick={() =>
                        run(async () => {
                           await askAgain(set.id);
                           setLooks(0);
                           setAsked(true);
                        })
                     }
                     type="button"
                  >
                     Ask the AI to read them again
                  </button>
               ) : null}
            </div>
         ) : null}
         {set?.status === 'sent' ? (
            <p className="text-xs text-[#bdb0dc]">This is a note for the team. It does not approve or reject anyone.</p>
         ) : data.on && set?.status !== 'waived' ? (
            <button
               className="text-sm font-semibold text-[#b4a6ff] underline disabled:opacity-60"
               disabled={busy}
               onClick={() => run(() => rpc('admin_video_answers_waive', { p_user_id: userId }))}
               type="button"
            >
               Skip the videos for this person
            </button>
         ) : null}
         {error ? <p className="text-xs text-[#ff9d9d]">{error}</p> : null}
      </section>
   );
}
