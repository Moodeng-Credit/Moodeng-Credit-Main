// Her, dressed, for the dashboard: the doll and its list of pictures come as their own small file, only for who has dressed
// her. While it loads, and when it fails, the picture of before stands there.
import { Component, type ComponentProps, type ReactNode, Suspense } from 'react';

import { forgetFailedPages, lazyPage } from '@/lib/lazyPage';
import type DollView from '@/views/pandesal/dress/Doll';

const Doll = lazyPage(() => import('@/views/pandesal/dress/Doll'));

class Plain extends Component<{ plain: ReactNode; children: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   componentDidCatch() {
      forgetFailedPages();
   }
   render() {
      return this.state.failed ? this.props.plain : this.props.children;
   }
}

export default function DollLazy({ plain, ...doll }: ComponentProps<typeof DollView> & { plain: ReactNode }) {
   return (
      <Plain plain={plain}>
         <Suspense fallback={plain}>
            <Doll {...doll} />
         </Suspense>
      </Plain>
   );
}
