import { useSearchParams } from 'react-router-dom';

import InfoNeededCard from '@/components/InfoNeeded';
import type { InfoNeeded } from '@/lib/infoNeeded';

/** Dev only: the home screen's "We need 2 things from you" card. &lang=fil for Filipino. Made-up, no calls. */
const SAMPLE: InfoNeeded = {
   amount: 40,
   token: 'sample',
   items: [{ label: 'Your latest payslip', hint: 'No payslip? A certificate of employment or your job contract works too' }],
   locked: { doc: 'sample', files: ['Bank-Transactions_2026-12.pdf'] }
};
export default function InfoNeededPreview() {
   const [params] = useSearchParams();
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto max-w-[440px] pt-6">
            <InfoNeededCard language={params.get('lang') === 'fil' ? 'fil' : 'en'} preview={SAMPLE} />
         </div>
      </div>
   );
}
