import { useCallback, useEffect, useState } from 'react';

import type { WebPayState } from '@/app/admin/scorecard/webPayView';
import { loadWebPay } from '@/app/admin/user/webPayApi';

/** Read once when the page opens; `off` = this screen does not show it. */
export function useWebPay(userId: string, off: boolean): { state: WebPayState; again: () => void } {
   const [got, setGot] = useState<{ userId: string; state: WebPayState } | null>(null);
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      if (off) return undefined;
      let live = true;
      loadWebPay(userId).then(
         (state) => live && setGot({ userId, state }),
         () => live && setGot({ userId, state: 'failed' })
      );
      return () => {
         live = false;
      };
   }, [userId, off, turn]);
   const again = useCallback(() => {
      setGot({ userId, state: 'retrying' });
      setTurn((n) => n + 1);
   }, [userId]);
   return { state: off ? null : got?.userId === userId ? got.state : 'loading', again };
}
