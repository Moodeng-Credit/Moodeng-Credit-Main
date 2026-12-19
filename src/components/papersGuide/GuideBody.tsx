import GuidePic from '@/components/papersGuide/GuidePic';
import { ShotCaption } from '@/components/papersGuide/GuideStrip';

import type { GuideSheetSpec } from '@/lib/papersGuide';

// One guide's pictures: the big ✓ (what to send), then a row of small ✗ (the usual wrong ones). In the example
// sheet and inline on /send/<token>.

export default function GuideBody({ spec }: { spec: Pick<GuideSheetSpec, 'ok' | 'no'> }) {
   return (
      <div className="flex flex-col gap-3" data-testid="guide-body">
         <div className="flex flex-col gap-1">
            <GuidePic ok size="big" slot={spec.ok.slot} />
            <ShotCaption className="text-[14px] leading-[18px]" shot={spec.ok} />
         </div>
         <ul className={`grid gap-2.5 ${spec.no.length > 2 ? 'grid-cols-3' : 'pgx-two grid-cols-2'}`}>
            {spec.no.map((shot) => (
               <li className="flex min-w-0 flex-col gap-1" key={shot.slot}>
                  <GuidePic ok={false} size="small" slot={shot.slot} />
                  <ShotCaption shot={shot} />
               </li>
            ))}
         </ul>
      </div>
   );
}
