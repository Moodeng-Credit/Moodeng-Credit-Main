// The line after a payout for the daily card, which the dashboard carries: the line, and "What you can get" behind it, come
// as their own small file when they are needed. Nothing is drawn while it loads or when it fails; the card never waits.
import { Component, type ComponentProps, type ReactNode, Suspense } from 'react';

import { forgetFailedPages, lazyPage } from '@/lib/lazyPage';
import type { NearestLine as Line } from '@/views/pandesal/Purse';

const NearestLine = lazyPage(() => import('@/views/pandesal/Purse').then((m) => ({ default: m.NearestLine })));
export const preloadNearestLine = () => void NearestLine.preload();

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

export default function NearestLineLazy(props: ComponentProps<typeof Line>) {
   return (
      <Quiet>
         <Suspense fallback={null}>
            <NearestLine {...props} />
         </Suspense>
      </Quiet>
   );
}
