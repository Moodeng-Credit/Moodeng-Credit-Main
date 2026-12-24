// The hook files import this: the hand-off tile and its API code load as their own small chunk, after the
// card it sits in has rendered. Renders nothing while loading or if the chunk fails.

import { Component, type ReactNode, Suspense } from 'react';

import { forgetFailedPages, lazyPage } from '@/lib/lazyPage';

const CapHandoff = lazyPage(() => import('@/views/tansan/CapHandoff'));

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

export default function CapHandoffLazy(props: { where: 'spin' | 'repay'; lost?: boolean; className?: string }) {
   return (
      <Quiet>
         <Suspense fallback={null}>
            <CapHandoff {...props} />
         </Suspense>
      </Quiet>
   );
}
