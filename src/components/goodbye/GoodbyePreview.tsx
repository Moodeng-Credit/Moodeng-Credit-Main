import { useSearchParams } from 'react-router-dom';

import GoodbyeScreen from '@/components/goodbye/GoodbyeScreen';

import { oldLoanSample } from '@/lib/oldLoanPlan';

import type { ClosedKind } from '../../../supabase/functions/_shared/closedWords';

const KINDS: readonly ClosedKind[] = ['applied', 'repaid', 'owing', 'old_loan', 'unknown'];

/** /goodbye-preview?kind=applied|repaid|owing|old_loan|unknown: the screen with made-up answers. */
export default function GoodbyePreview() {
   const [params] = useSearchParams();
   const kind = KINDS.find((one) => one === params.get('kind')) ?? 'applied';
   return <GoodbyeScreen key={kind} previewKind={kind} previewPlan={kind === 'old_loan' ? oldLoanSample('active') : undefined} />;
}
