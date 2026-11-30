import type { ReactNode } from 'react';

import type { Cards2Copy } from '@/components/cards2/copy';
import { Cards2Card, MoodengPose, PaintedHeader } from '@/components/cards2/primitives';

import type { WhichLoanOptionView, WhichLoanView } from '@/lib/whichLoan';

// E1–E3 "Which loan do you want?" (cards v2): the same view (src/lib/whichLoan whichLoanView: grow / spin /
// "My full limit") and the same slide-to-choose handles (passed in from WhichLoanCard, which keeps all the
// choosing logic), under the painted rooftop scene with Moodeng thinking. Each option shows the two pastel
// steps: the tall one for the full limit, the short one for a smaller loan.

export default function WhichLoanCardV2({
   view,
   copy,
   renderSlide
}: {
   view: WhichLoanView;
   copy: Cards2Copy;
   renderSlide: (option: WhichLoanOptionView) => ReactNode;
}) {
   return (
      <Cards2Card theme="loan" className="which" aria-labelledby="which-loan-title" data-testid="which-loan-card" data-view="choose">
         <PaintedHeader bg="bg-loan" title={<span id="which-loan-title">{view.title}</span>}>
            <MoodengPose pose="h-think" alt={copy.thinkAlt} />
         </PaintedHeader>
         <div className="body">
            {view.options.map((option) => (
               <div key={option.choice} className={`opt ${option.main ? 'g' : 's'}`} data-option={option.choice}>
                  <span className={`oi ${option.main ? 'g' : 's'}`} aria-hidden="true">
                     <i />
                     <svg viewBox="0 0 24 24">
                        {option.choice === 'full' ? (
                           <path
                              d="M12 20V5m0 0l-6 6m6-6l6 6"
                              fill="none"
                              stroke="#6b55f7"
                              strokeWidth="3.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                           />
                        ) : (
                           <path d="M5 12h14" fill="none" stroke="#8a7fb0" strokeWidth="3.6" strokeLinecap="round" />
                        )}
                     </svg>
                  </span>
                  <div className="ot">
                     {option.tag ? <i className="tg">{option.tag}</i> : null}
                     <b>{option.title}</b>
                     <p>{option.body}</p>
                  </div>
                  {renderSlide(option)}
               </div>
            ))}
         </div>
      </Cards2Card>
   );
}
