'use client';

import { useEffect, useRef, useState } from 'react';

import { type AskDraft, askForPapers, draftAskPapers } from '@/app/admin/adminSupabase';
import { alreadySent, askFacts, askHint, askPreview } from '@/app/admin/askPapers';
import { BentoState } from '@/app/admin/bento/Bento';
import { errorMessage } from '@/app/admin/requestLook';
import { type AskMissing, bkk } from '@/app/admin/requestPipeline';
import type { RequestFiles } from '@/app/admin/useRequestFiles';

// "Ask for what's missing": one message for every paper still missing (George, 2026-12-18: "not for each part, but like
// a button"). Gemini first looks at what they already sent; a person sees it, ticks, and taps Send.

type Props = {
   userId: string;
   ask: AskMissing;
   files: RequestFiles;
   onCancel: () => void;
   onSent: (asked: string, removeAt: string | null) => Promise<void>;
};

export default function RequestAskForm({ userId, ask, files, onCancel, onSent }: Props) {
   const [ticked, setTicked] = useState(() => new Set(ask.papers.map((p) => p.id)));
   const [message, setMessage] = useState('');
   const [draft, setDraft] = useState<AskDraft | null>(null);
   const [looking, setLooking] = useState(true);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   // What the person changed stays as they left it when the AI answers late.
   const touched = useRef({ ticks: false, message: false });
   // The list the AI was given: its file numbers point into this one.
   const given = useRef(files.items);
   const loaded = files.ready || files.failed;
   const heading = useRef<HTMLHeadingElement>(null);
   useEffect(() => heading.current?.focus(), []);

   useEffect(() => {
      if (!loaded) return;
      let live = true;
      given.current = files.items;
      draftAskPapers(askFacts(ask, files.answers, files.items))
         .then((d) => {
            if (!live) return;
            setDraft(d);
            if (!touched.current.message) setMessage(d.message);
            if (!touched.current.ticks) {
               const there = alreadySent(d);
               setTicked(new Set(ask.papers.map((p) => p.id).filter((id) => !there.includes(id))));
            }
         })
         // The AI is only help: without it the ask still goes out with the papers named.
         .catch(() => undefined)
         .finally(() => live && setLooking(false));
      return () => {
         live = false;
      };
      // Once per opening: a label marked in the viewer must not start it again.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [loaded]);

   const asked = ask.papers.filter((p) => ticked.has(p.id));
   const send = async () => {
      setBusy(true);
      setFailed(null);
      try {
         const r = await askForPapers(
            userId,
            asked.map((p) => p.id),
            message
         );
         await onSent(r.asked, r.remove_at);
      } catch (err) {
         const words = errorMessage(err);
         setFailed(words.charAt(0).toUpperCase() + words.slice(1));
         setBusy(false);
      }
   };

   return (
      <form
         onSubmit={(e) => {
            e.preventDefault();
            if (asked.length && !busy) void send();
         }}
      >
         <h3 ref={heading} tabIndex={-1} className="outline-none">
            Ask for what’s missing
         </h3>
         <p role="status" className="bento-dim mt-1">
            {looking
               ? 'Gemini is looking at what they already sent…'
               : draft?.ai
                 ? 'Gemini looked at what they already sent.'
                 : 'Gemini did not answer. You can still send this.'}
         </p>
         <ul className="mt-2">
            {ask.papers.map((p) => {
               const hint = askHint(p.id, draft, given.current, files.docs.papers);
               return (
                  <li key={p.id}>
                     <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
                        <input
                           type="checkbox"
                           checked={ticked.has(p.id)}
                           onChange={() => {
                              touched.current.ticks = true;
                              setTicked((cur) => {
                                 const next = new Set(cur);
                                 if (!next.delete(p.id)) next.add(p.id);
                                 return next;
                              });
                           }}
                           className="bento-tick"
                        />
                        <span>
                           <span className="font-semibold">{p.label}</span>{' '}
                           {p.words === 'Not sent' ? null : (
                              <span className="bento-dim">{p.words.charAt(0).toLowerCase() + p.words.slice(1)}</span>
                           )}
                        </span>
                     </label>
                     {hint ? (
                        <div className="mb-2 pl-8">
                           <BentoState tone="warn">{hint.words}</BentoState>{' '}
                           {hint.file ? (
                              <button type="button" onClick={() => files.onOpen(hint.file as string, 0)} className="bento-link">
                                 Open it
                              </button>
                           ) : null}
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </ul>
         <label className="mt-2 block font-semibold">
            Your note, shown on the page where they send the papers
            <textarea
               rows={2}
               maxLength={300}
               value={message}
               onChange={(e) => {
                  touched.current.message = true;
                  setMessage(e.target.value);
               }}
               className="bento-field mt-1 block font-medium"
            />
         </label>
         {asked.length ? (
            <p className="bento-dim mt-2 max-w-[75ch]">
               Goes to their phone, and shows on their home screen in the app: “{askPreview(asked.map((p) => p.label))}”
            </p>
         ) : (
            <p className="mt-2">
               <BentoState tone="warn">Nothing is ticked. Open the file, and if it is the right one, approve instead.</BentoState>
            </p>
         )}
         {ask.open ? (
            <p className="bento-dim mt-1">
               They have a link from {bkk(ask.open.since)}, {ask.open.seen ? 'opened' : 'not opened yet'}. This goes on the same link.
            </p>
         ) : null}
         {failed ? (
            <p role="alert" className="mt-2">
               <BentoState tone="bad">{failed}</BentoState>
            </p>
         ) : null}
         <div className="mt-4 flex flex-wrap gap-3">
            <button type="submit" disabled={busy || !asked.length} className="bento-btn" data-kind="ink">
               {busy ? 'Sending…' : 'Send'}
            </button>
            <button type="button" onClick={onCancel} className="bento-btn">
               Cancel
            </button>
         </div>
      </form>
   );
}
