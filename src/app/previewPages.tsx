import { useParams } from 'react-router-dom';

import CreditRecordPage from '@/app/r/page';
import MyRecordPage from '@/app/record/page';
import SpinPage from '@/app/spin/page';
import { NewUserPauseScreen } from '@/components/NewUserPauseScreen';

import { MY_RECORD_SAMPLES, RECORD_PAGE_SAMPLES } from '@/lib/creditRecordSample';
import { SPIN_PREVIEW_STATE } from '@/lib/spinWheel';

// Pages with made-up answers, on preview hosts only (App.tsx, canShowPreviewRoutes). Here and not in App.tsx, so nobody else downloads the samples.

export const SpinPreview = () => <SpinPage sample={SPIN_PREVIEW_STATE} />;
export const MyRecordPreview = () => <MyRecordPage preview={MY_RECORD_SAMPLES.shared} />;
export const NewUserPausePreview = () => (
   <NewUserPauseScreen lang={new URLSearchParams(window.location.search).get('lang') === 'fil' ? 'fil' : 'en'} />
);
/** /r-preview/NAME: one of RECORD_PAGE_SAMPLES; any other name shows nothing. */
export function CreditRecordPreview() {
   const { name = '' } = useParams();
   return name in RECORD_PAGE_SAMPLES ? <CreditRecordPage key={name} preview={RECORD_PAGE_SAMPLES[name]} /> : null;
}
