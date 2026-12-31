import { useSearchParams } from 'react-router-dom';

import { DocumentsPreview } from '@/app/documents/page';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';
import { sampleQuestions } from '@/views/dashboard-v2/paperQuestionStates';

/** DEV: /documents-preview, with &ask=<name>+<name>: any of the questions we ask about a paper (paperQuestionStates.ts). */
export default function DocumentsAskPreview() {
   useBadPhone();
   const [params] = useSearchParams();
   return <DocumentsPreview ask={sampleQuestions(params.get('ask') ?? '', params.get('lang') === 'fil' ? 'fil' : 'en')} />;
}
