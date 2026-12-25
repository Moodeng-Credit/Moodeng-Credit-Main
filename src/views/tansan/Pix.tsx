// A code-drawn picture in the HTML around the races, sized in art pixels: `unit` screen pixels per art pixel,
// snapped to whole device pixels so every art pixel has the same size on any phone.
import type { CSSProperties } from 'react';

import type { Frame } from '@/games/pixel/grid';
import { PixelActor } from '@/games/pixel/PixelActor';
import { headOf } from '@/views/tansan/aroundArt';
import type { RivalId } from '@/views/tansan/config';
import { snapUnit } from '@/views/tansan/pixelSize';

export function Pix(props: {
   at: (seconds: number) => Frame;
   clip: string;
   unit?: number;
   cover?: boolean;
   /** Motion off: show only the clip's first picture. */
   rm?: boolean;
   fps?: number;
   flip?: boolean;
   className?: string;
   style?: CSSProperties;
}) {
   const { at, clip, unit = 2, cover = false, rm = false, fps, flip, className, style } = props;
   const f = at(0);
   const u = snapUnit(unit, cover);
   return (
      <PixelActor
         at={rm ? () => f : at}
         clip={rm ? `${clip}/still` : clip}
         fps={fps}
         flip={flip}
         className={className ? `px ${className}` : 'px'}
         style={{ width: f.w * u, height: f.h * u, ...style }}
      />
   );
}

/** A runner's face on the course bar, its middle on the point the bar moves it to. */
export function CourseHead({ id }: { id: 'you' | RivalId }) {
   const f = headOf(id, id === 'you');
   return <Pix at={() => f} clip={id} unit={1.5} fps={0.2} style={{ marginLeft: (-f.w * snapUnit(1.5)) / 2 }} />;
}
