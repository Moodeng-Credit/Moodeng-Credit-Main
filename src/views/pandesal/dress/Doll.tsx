// Her, dressed: her own pictures and one see-through picture per piece, all on one canvas (layers.ts). Nothing is loaded that
// she does not wear. `live` (the dressing room only): a piece settles on her when it is put on, the one it replaces fades, and
// a piece still on its way shows as a soft shape in its place.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CANVAS, type Layer, TOES } from '@/views/pandesal/dress/layers';
import { DRESS_ART, pieceOf, placeOf, stack } from '@/views/pandesal/dress/model';
import type { DressWorn } from '@/views/pandesal/types';

type Drawn = { piece: string | null; layer: Layer };
const BOX: CSSProperties = { position: 'relative', display: 'block', aspectRatio: `${CANVAS.w} / ${CANVAS.h}` };
const IMG: CSSProperties = { position: 'absolute', maxWidth: 'none', pointerEvents: 'none', userSelect: 'none' };

function Piece({ d, leaving, fresh, tint }: { d: Drawn; leaving?: boolean; fresh: boolean; tint?: boolean }) {
   const [here, setHere] = useState(false);
   const img = useRef<HTMLImageElement>(null);
   useLayoutEffect(() => {
      if (img.current?.complete) setHere(true);
   }, []);
   const at = { ...IMG, ...placeOf(d.layer) };
   return (
      <>
         {here || leaving || !fresh ? null : <i className="doll-wait" style={at} />}
         <img
            ref={img}
            src={DRESS_ART(d.layer[0])}
            alt=""
            draggable={false}
            className={leaving ? 'doll-off' : fresh ? (here ? (tint ? 'doll-tint' : 'doll-on') : 'doll-hid') : undefined}
            style={at}
            onLoad={() => setHere(true)}
            data-layer={d.layer[0]}
         />
      </>
   );
}

export default function Doll({
   worn,
   label,
   live = false,
   className,
   style
}: {
   worn: DressWorn;
   /** What a screen reader says; empty = the picture is only decoration. */
   label: string;
   live?: boolean;
   className?: string;
   style?: CSSProperties;
}) {
   const now = stack(worn);
   const key = now.map((d) => d.layer[0]).join();
   const before = useRef<Drawn[]>(now);
   const first = useRef(new Set(now.map((d) => d.layer[0])));
   const [gone, setGone] = useState<Drawn[]>([]);
   const tinted = useRef(new Set<string>());
   for (const d of now)
      if (before.current.some((b) => b.piece && d.piece && b.piece !== d.piece && pieceOf(b.piece) === pieceOf(d.piece)))
         tinted.current.add(d.layer[0]);
   useEffect(() => {
      if (!live) return;
      const files = key.split(',');
      const left = before.current.filter((d) => d.piece && !files.includes(d.layer[0]));
      before.current = stack(worn);
      // (what was there when the page opened settles too, when it is put on again)
      for (const seen of [first.current, tinted.current]) for (const f of seen) if (!files.includes(f)) seen.delete(f);
      setGone(left);
      if (!left.length) return;
      const id = window.setTimeout(() => setGone([]), 220);
      return () => window.clearTimeout(id);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says everything about `worn`
   }, [key, live]);
   const leaving = gone.filter((d) => !now.some((n) => n.layer[0] === d.layer[0]));
   const all = [...now.map((d) => ({ d, leaving: false })), ...leaving.map((d) => ({ d, leaving: true }))].sort(
      (a, b) => a.d.layer[1] - b.d.layer[1]
   );
   return (
      <span
         className={className}
         style={{ ...BOX, ...style }}
         {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
         data-doll={Object.values(worn).join(' ')}
      >
         {all.map(({ d, leaving: off }) => (
            <Piece
               key={d.layer[0]}
               d={d}
               leaving={off}
               fresh={live && d.layer !== TOES && !first.current.has(d.layer[0])}
               // the same piece in another colour: it does not fall on her again
               tint={tinted.current.has(d.layer[0])}
            />
         ))}
      </span>
   );
}
