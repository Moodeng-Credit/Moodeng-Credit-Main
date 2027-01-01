// Moodeng in her room: the still of before first, and once the page has drawn, Moodeng who moves (Moo.tsx, its own small
// file, and the one sheet of what she wears). If either never comes, the still stays.
import { type ComponentType, type MutableRefObject, type ReactNode, useEffect, useState } from 'react';

import type Moo from '@/views/pandesal/moo/Moo';
import type { MooHandle } from '@/views/pandesal/moo/Moo';

type Props = Omit<Parameters<typeof Moo>[0], 'onReady'>;
type Drawn = ComponentType<Parameters<typeof Moo>[0]>;

/** `key` it by her outfit: another sheet starts from its own still. */
export default function LiveMoo({
   children,
   known,
   ...p
}: Props & {
   handle: MutableRefObject<MooHandle | null>;
   /** What she wears has been read: before that no sheet is asked for. */
   known: boolean;
   children: ReactNode;
}) {
   const [drawn, setDrawn] = useState<{ It: Drawn } | null>(null);
   const [ready, setReady] = useState(false);
   useEffect(() => {
      let gone = false;
      // after the first picture of the page, and after what it still loads
      const t = window.setTimeout(() => {
         import('@/views/pandesal/moo/Moo').then(
            (m) => !gone && setDrawn({ It: m.default }),
            () => undefined
         );
      }, 250);
      return () => {
         gone = true;
         window.clearTimeout(t);
      };
   }, []);
   return (
      <>
         {ready ? null : children}
         {drawn && known ? <drawn.It {...p} onReady={() => setReady(true)} /> : null}
      </>
   );
}
