import { useEffect, useId, useRef, useState } from 'react';

import { Check, MessageCircle, Paperclip, Pencil, RefreshCw } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import type { AskBox } from '@/app/admin/sortBoard/sortBoardModel';

import { ASK_MAX, ASK_MIN, type AskKind, kindOf } from '../../../../supabase/functions/_shared/applicantAskWords';

const KINDS: ReadonlyArray<{ id: AskKind; words: string; icon: typeof Pencil }> = [
   { id: 'question', words: 'Typed answer', icon: MessageCircle },
   { id: 'proof', words: 'Photo or file', icon: Paperclip }
];

/** The one question a person gets: read it, change it, or take another. On their card and again before Confirm. */
export function AskQuestionBox({
   name,
   box,
   short = false,
   seen = false,
   onChange
}: {
   name: string;
   box: AskBox | undefined;
   /** In the summary: the question and Change, the rest was on their card. */
   short?: boolean;
   /** Their card already shows what they answered before. */
   seen?: boolean;
   onChange: (box: AskBox) => void;
}) {
   const [typing, setTyping] = useState(false);
   const field = useRef<HTMLTextAreaElement | null>(null);
   const id = useId();
   useEffect(() => {
      const box = field.current;
      if (!typing || !box || box === document.activeElement) return;
      box.focus();
      // iPhone puts the cursor at the front: they want to add to the question.
      box.setSelectionRange(box.value.length, box.value.length);
   }, [typing]);
   const byHand = () => {
      onChange({ state: 'ready', options: [], ask: { en: '', local: null, kind: 'question' } });
      setTyping(true);
   };

   if (!box || box.state === 'writing')
      return (
         <div className="sb-ask" data-testid="ask-box">
            <BentoState tone="plain">Reading their answers to write a question…</BentoState>
            <button aria-label={`Write the question for ${name} yourself`} className="bento-link" onClick={byHand} type="button">
               Write it myself
            </button>
         </div>
      );
   if (box.state === 'blocked')
      return (
         <div className="sb-ask" data-testid="ask-box">
            <BentoState tone="warn">Not now. {box.why}</BentoState>
         </div>
      );
   if (box.state === 'again')
      return (
         <div className="sb-ask" data-testid="ask-box">
            <p className="sb-label">Asked {box.asked}, no answer yet. Confirm sends it again:</p>
            {box.items.map((item) => (
               <p className="sb-ask-words" key={item}>
                  {item}
               </p>
            ))}
         </div>
      );

   const { ask, options } = box;
   const set = (next: typeof ask, picked = false) => onChange({ ...box, ask: next, picked });
   const at = options.findIndex((o) => o.en === ask.en);
   const open = typing || ask.en.trim().length < ASK_MIN;
   return (
      <div className="sb-ask" data-testid="ask-box">
         {box.answered && !short && !seen ? <BentoState tone="warn">They answered your last question: {box.answered}</BentoState> : null}
         {box.failed && !ask.en ? <BentoState tone="warn">The AI has no question for them. Type yours.</BentoState> : null}
         {open ? (
            <>
               <label className="sb-label" htmlFor={id}>
                  Your question. They see exactly these words.
               </label>
               <textarea
                  className="sb-ask-field"
                  data-testid="ask-field"
                  id={id}
                  maxLength={ASK_MAX}
                  // The Filipino line was made for the AI's words, so it goes once those change. Words that ask for a
                  // photo get the photo button, until they pick one themselves.
                  onChange={(e) => {
                     const en = e.target.value;
                     set({ en, local: null, kind: box.picked ? ask.kind : kindOf(en) }, box.picked);
                  }}
                  onFocus={() => setTyping(true)}
                  placeholder="For example: What will you use the loan for?"
                  ref={field}
                  rows={3}
                  value={ask.en}
               />
               {/* Open until Done: closing when the box loses the cursor would swallow the tap that comes next. */}
               {typing && ask.en.trim().length >= ASK_MIN ? (
                  <button
                     aria-label={`Done with the question for ${name}`}
                     className="bento-link"
                     onClick={() => setTyping(false)}
                     type="button"
                  >
                     <Check aria-hidden="true" size={18} strokeWidth={3} /> Done
                  </button>
               ) : null}
            </>
         ) : (
            <>
               {short ? null : <p className="sb-label">They get this question:</p>}
               <p className="sb-ask-words">{ask.en}</p>
               {ask.local && !short ? <p className="bento-dim sb-ask-local">{ask.local}</p> : null}
               <div className="sb-ask-tools">
                  <button
                     aria-label={`Change the question for ${name}`}
                     className="bento-link"
                     onClick={() => setTyping(true)}
                     type="button"
                  >
                     <Pencil aria-hidden="true" size={17} /> Change
                  </button>
                  {!short && (options.length > 1 || (options.length === 1 && at < 0)) ? (
                     <button
                        aria-label={`Another question for ${name}`}
                        className="bento-link"
                        onClick={() => set(options[(at + 1) % options.length])}
                        type="button"
                     >
                        <RefreshCw aria-hidden="true" size={17} /> {at < 0 ? 'Use the AI’s' : 'Another one'}
                     </button>
                  ) : null}
               </div>
            </>
         )}
         {short && !open ? null : (
            <div aria-label={`How ${name} answers`} className="sb-ask-kinds" role="group">
               {KINDS.map(({ id: kind, words, icon: Icon }) => (
                  <button
                     aria-pressed={ask.kind === kind}
                     className="bento-chip sb-reason"
                     key={kind}
                     onClick={() => set({ ...ask, kind }, true)}
                     type="button"
                  >
                     <Icon aria-hidden="true" size={18} /> {words}
                  </button>
               ))}
            </div>
         )}
      </div>
   );
}
