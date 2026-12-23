import { type RefObject, useState } from 'react';

import { X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { getFaqsForLocale } from '@/views/support/data/faqs';

const PUBLIC_COMMON_QUESTIONS = getFaqsForLocale('en');

/** "Common questions" on the public board. Its own file: the answers are long and only some visitors open it. */
export default function PublicQuestionsMenu({
   clickOutsideRef,
   onClose
}: {
   clickOutsideRef: RefObject<HTMLDivElement>;
   onClose: () => void;
}) {
   // Answers are clamped to 3 lines by default; tapping a question expands the full
   // text. Previously the clamp produced a dead "…" with no way to read the rest.
   const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);

   return (
      <div
         ref={clickOutsideRef}
         className="absolute left-md-4 right-md-4 top-[calc(100%+4px)] z-[70] rounded-[22px] border border-md-primary-100 bg-white p-md-4 shadow-[0_18px_46px_rgba(44,19,82,0.16)]"
      >
         <div className="mb-md-3 flex items-start justify-between gap-md-3">
            <div>
               <p className="text-md-h5 font-semibold text-md-heading">Common questions</p>
               <p className="mt-1 text-md-b3 font-medium text-md-neutral-800">Quick answers before you sign up.</p>
            </div>
            <button
               type="button"
               onClick={onClose}
               aria-label="Close common questions"
               className="size-9 shrink-0 rounded-full bg-md-neutral-200 text-md-neutral-1000 inline-flex items-center justify-center active:bg-md-neutral-300"
            >
               <X className="size-5" strokeWidth={2.25} />
            </button>
         </div>

         <div
            className="max-h-[56vh] overflow-y-auto overscroll-contain flex flex-col divide-y divide-md-neutral-400 rounded-md-lg border border-md-neutral-400 bg-md-neutral-100"
            data-tour-target="request-common-questions-panel"
         >
            {PUBLIC_COMMON_QUESTIONS.map((item) => {
               const isExpanded = expandedQuestion === item.question;
               return (
                  <button
                     key={item.question}
                     type="button"
                     onClick={() => setExpandedQuestion(isExpanded ? null : item.question)}
                     aria-expanded={isExpanded}
                     className="px-md-3 py-md-3 text-left"
                  >
                     <p className="text-md-b2 font-semibold text-md-heading">{item.question}</p>
                     <p
                        className={`mt-1 whitespace-pre-line text-md-b3 font-medium leading-[1.45] text-md-neutral-800 ${
                           isExpanded ? '' : 'line-clamp-3'
                        }`}
                     >
                        {item.answer}
                     </p>
                     <span className="mt-1 inline-block text-md-b3 font-semibold text-md-primary-1200">
                        {isExpanded ? 'Show less' : 'Read more'}
                     </span>
                  </button>
               );
            })}
         </div>

         <div className="mt-md-3 grid grid-cols-2 gap-md-2">
            <Link
               to={`/request-board?tour=1&tourRun=${Date.now()}`}
               onClick={onClose}
               className="rounded-md-lg bg-md-primary-1200 px-md-3 py-md-3 text-center text-md-b2 font-semibold text-md-neutral-100"
            >
               Take tour
            </Link>
            <Link
               to="/support/getting-started"
               onClick={onClose}
               className="rounded-md-lg border border-md-primary-200 bg-md-primary-100 px-md-3 py-md-3 text-center text-md-b2 font-semibold text-md-primary-1200"
            >
               See more
            </Link>
         </div>
      </div>
   );
}
