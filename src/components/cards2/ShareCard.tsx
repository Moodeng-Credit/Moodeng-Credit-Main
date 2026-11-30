import type { Cards2Copy } from '@/components/cards2/copy';
import { art, MoodengPose } from '@/components/cards2/primitives';

// D2 the picture a friend receives (cards v2): no face, no name, no promise to the friend. "Small loans. No
// 5-6.", Moodeng with open arms, the invite code on a jeepney-style plate and the site. The same layout is
// drawn to a picture for sharing (shareCardImage.ts).

export const SHARE_SITE = 'moodeng.app';

export default function ShareCard({ copy, code }: { copy: Cards2Copy; code: string }) {
   return (
      <div className="c2">
         <div className="ph sharec" data-testid="cards2-share-card">
            <div className="shimg" style={{ backgroundImage: `url(${art('bg-earn')})` }}>
               <div className="say big">
                  <b>{copy.shareLine}</b>
               </div>
               <MoodengPose pose="h-hug" alt={copy.hugAlt} />
               <div className="plate">
                  <small>{copy.myCode}</small>
                  <b>{code}</b>
               </div>
               <span className="site">{SHARE_SITE}</span>
            </div>
         </div>
      </div>
   );
}
