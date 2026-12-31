import { Navigate, useParams } from 'react-router-dom';

import SendPage from '@/app/send/page';
import { SEND_PAGE_SAMPLES } from '@/app/send/sample';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';

/** /send-preview/<name> (design check only): its own file, so the samples reach no borrower. */
export default function SendPreview() {
   const { name = '' } = useParams();
   useBadPhone();
   const sample = SEND_PAGE_SAMPLES[name];
   return sample ? <SendPage key={name} preview={sample} /> : <Navigate to="/" replace />;
}
