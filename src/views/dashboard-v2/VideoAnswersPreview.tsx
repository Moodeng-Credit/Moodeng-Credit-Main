import { useSearchParams } from 'react-router-dom';

import { VIDEO_FAULT_IDS } from '@/lib/videoFaults';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';
import VideoAnswersStep, { type VideoPreview } from '@/views/dashboard/components/VideoAnswersStep';

/**
 * Dev only: the surprise video questions in each state, no account, no camera and no calls.
 * ?state=ready|next|rec|watch|film|typing|thanks|excuses|excuse, or fault:<id> (src/lib/videoFaults.ts) for a card. &lang=fil for Filipino,
 * &text=150 and &theme=dark as a cheap phone. Made-up question.
 */
const STATES: VideoPreview[] = [
   ...(['ready', 'next', 'rec', 'watch', 'film', 'typing', 'thanks', 'excuses', 'excuse'] as const),
   ...VIDEO_FAULT_IDS.map((id) => `fault:${id}` as const)
];

export default function VideoAnswersPreview() {
   useBadPhone();
   const [params] = useSearchParams();
   const asked = params.get('state') as VideoPreview | null;
   const state = asked && STATES.includes(asked) ? asked : 'ready';
   return (
      <div className="dashboard-v2 flex min-h-screen flex-col bg-[#F3EEFB] sm:py-6">
         <div className="mx-auto flex min-h-screen w-full max-w-[393px] flex-col overflow-hidden bg-white dark:bg-[#100d17] sm:min-h-[760px] sm:rounded-[20px]">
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
