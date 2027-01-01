// The card is its own small file, only for who has a gift. Should it fail to load, nothing is shown and the gift stays unseen.
import { Component, type ComponentProps, type ReactNode, Suspense, useEffect } from 'react';

import { forgetFailedPages, lazyPage } from '@/lib/lazyPage';
import type { PdlLang } from '@/views/pandesal/strings';
import type { ZooState } from '@/views/pandesal/zoo/useZooGift';
import type CardView from '@/views/pandesal/zoo/ZooCard';

const Card = lazyPage(() => import('@/views/pandesal/zoo/ZooCard'));

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   componentDidCatch() {
      forgetFailedPages();
   }
   render() {
      return this.state.failed ? null : this.props.children;
   }
}

export default function ZooCardLazy(props: ComponentProps<typeof CardView>) {
   return (
      <Quiet>
         <Suspense fallback={null}>
            <Card {...props} />
         </Suspense>
      </Quiet>
   );
}

/** A gift she has not seen yet: the card comes up by itself, once. `blocked` = something else is in front; it waits. */
export function ZooArrival({
   state,
   lang,
   from,
   blocked = false,
   onOpenChange
}: {
   state: ZooState | null;
   lang: PdlLang;
   from: string;
   blocked?: boolean;
   onOpenChange?: (open: boolean) => void;
}) {
   const up = Boolean(state?.zoo.newest && !state.zoo.newest.seen) && !blocked;
   useEffect(() => {
      onOpenChange?.(up);
   }, [up, onOpenChange]);
   return up && state ? <ZooCardLazy zoo={state.zoo} lang={lang} from={from} onClose={state.seen} /> : null;
}
