import { useSearchParams } from 'react-router-dom';

import InfoNeededCard from '@/components/InfoNeeded';
import PaperQuestionsCard from '@/components/PaperQuestionsCard';

import type { InfoNeeded } from '@/lib/infoNeeded';

import { whosePaperQuestion } from '../../../supabase/functions/_shared/whosePaper';

/** Dev only: the home screen's "We need 2 things from you" card. &lang=fil for Filipino, &whose=1 for a paper in another name, &notries=1 for no password tries left. Made-up, no calls. */
const SAMPLE: InfoNeeded = {
   amount: 40,
   token: 'sample',
   items: [{ label: 'Your latest payslip', hint: 'No payslip? A certificate of employment or your job contract works too' }],
   locked: { doc: 'sample', files: ['Bank-Transactions_2026-12.pdf'], triesLeft: 5 },
   lockedLink: { token: 'sample', files: ['Your latest payslip'], triesLeft: 10 }
};
export default function InfoNeededPreview() {
   const [params] = useSearchParams();
   const whose = whosePaperQuestion('LORNA S CRUZ', 'Philippines');
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-6 pt-6">
            <PaperQuestionsCard
               language={params.get('lang') === 'fil' ? 'fil' : 'en'}
               preview={{
                  doc: 'sample',
                  sentAt: '2026-12-16T04:00:00Z',
                  paper: null,
                  total: params.has('whose') ? 3 : 2,
                  open: [
                     ...(params.has('whose')
                        ? [{ id: whose.id, q: params.get('lang') === 'fil' ? whose.local : whose.en, kind: whose.kind }]
                        : []),
                     { id: 'q1', q: 'Can you send the payslip for the first half of November too?', kind: 'file' },
                     { id: 'q2', q: 'Who sent you the ₱5,000 on Nov 14?', kind: 'text' }
                  ]
               }}
            />
            <InfoNeededCard
               language={params.get('lang') === 'fil' ? 'fil' : 'en'}
               preview={params.has('notries') && SAMPLE.locked ? { ...SAMPLE, locked: { ...SAMPLE.locked, triesLeft: 0 } } : SAMPLE}
            />
         </div>
      </div>
   );
}
