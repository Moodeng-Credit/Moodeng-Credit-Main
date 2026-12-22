import { useSearchParams } from 'react-router-dom';

import VideoAnswersStep, { type VideoPreview } from '@/views/dashboard/components/VideoAnswersStep';

/**
 * Dev only: the surprise video questions in each state, no account, no camera and no calls.
 * ?state=ready|next|rec|watch|fail|film|typing|notsent|silent|thanks|excuses|excuse, &lang=fil for Filipino. Made-up question.
 */
const STATES: VideoPreview[] = ['ready', 'next', 'rec', 'watch', 'fail', 'film', 'typing', 'notsent', 'silent', 'thanks', 'excuses', 'excuse'];

export default function VideoAnswersPreview() {
   const [params] = useSearchParams();
   const asked = params.get('state') as VideoPreview | null;
   const state = asked && STATES.includes(asked) ? asked : 'ready';
   return (
      <div className="dashboard-v2 flex min-h-screen flex-col bg-[#F3EEFB] sm:py-6">
         <div className="mx-auto flex min-h-screen w-full max-w-[393px] flex-col overflow-hidden bg-white sm:min-h-[760px] sm:rounded-[20px]">
            <VideoAnswersStep
               context="loan"
               key={state}
               language={params.get('lang') === 'fil' ? 'fil' : 'en'}
               onBack={() => undefined}
               onDone={() => undefined}
               preview={state}
            />
         </div>
      </div>
   );
}
