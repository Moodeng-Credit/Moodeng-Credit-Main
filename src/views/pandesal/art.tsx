// The painted pieces both screens share: asset paths (public/pandesal, WebP) and the item art with its number.
import type { ItemId } from '@/views/pandesal/types';

export const PDL_ART = (name: string) => `/pandesal/${name}.webp`;

const ART_IMG: Record<ItemId, string> = { limit: 'sign', spin: 'wheel', lucky: 'ticket', fee: 'tag' };

/** An item's painting with its number painted on (decorative: the name next to it carries the meaning). */
export function ItemArt({ id, label }: { id: ItemId; label: string | null }) {
   return (
      <span className={`art a-${id}`} aria-hidden="true">
         <img src={PDL_ART(ART_IMG[id])} alt="" draggable={false} />
         {label ? <em>{label}</em> : null}
      </span>
   );
}

export function RollIcon() {
   return <img src={PDL_ART('roll')} alt="" draggable={false} />;
}

/** The wooden "Your limit" sign; `from` set = the old number slides out and the new one in (`push`: sideways, the hub's way). */
export function LimitSign({ label, from, to, push = false }: { label: string; from: number | null; to: number; push?: boolean }) {
   return (
      <div className="sign">
         <img src={PDL_ART('sign')} alt="" draggable={false} />
         <div className="sg-l">{label}</div>
         <div className={`sg-n${push && from !== null ? ' push' : ''}`}>
            {from !== null ? (
               <>
                  <span className="old">${from}</span>
                  <span className="new" data-limit-shown>
                     ${to}
                  </span>
               </>
            ) : (
               <span data-limit-shown>${to}</span>
            )}
         </div>
      </div>
   );
}
