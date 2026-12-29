import { useCallback, useEffect, useRef, useState } from 'react';

import { papersPollMs } from '@/lib/papersStep';
import { type RequestCard, requestCard, requestCardPolls } from '@/lib/requestStatus';
import { fetchMyRequestStatus, readRequest, type RequestStatusRead } from '@/lib/requestStatusApi';

export type RequestStatusView = {
   /** null = not known yet. false = the card is switched off (or not for them): every screen stays as before. */
   on: boolean | null;
   read: RequestStatusRead | null;
   card: RequestCard | null;
   refresh: () => Promise<void>;
};

/** The signed-in borrower's "Your request" card, kept fresh while the screen is open. `userId` null = don't ask. */
export function useRequestStatus(userId: string | null | undefined): RequestStatusView {
   const [state, setState] = useState<{ user: string; on: boolean; read: RequestStatusRead | null } | null>(null);
   // Only the newest look counts: a slow older one must not bring back something they already fixed.
   const turn = useRef(0);
   const checkingSince = useRef<number | null>(null);

   const refresh = useCallback(async () => {
      if (!userId) return;
      const mine = ++turn.current;
      const status = await fetchMyRequestStatus();
      if (!status || mine !== turn.current) return;
      if (!status.on) {
         setState({ user: userId, on: false, read: null });
         return;
      }
      const read = await readRequest(userId, status.request);
      if (mine === turn.current) setState({ user: userId, on: true, read });
   }, [userId]);

   useEffect(() => {
      if (!userId) return;
      void refresh();
      // Back from sending it in another tab or app: the card catches up.
      const onShow = () => {
         if (document.visibilityState === 'visible') void refresh();
      };
      document.addEventListener('visibilitychange', onShow);
      const looks = turn;
      return () => {
         looks.current++;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [userId, refresh]);

   // Another account on the same phone never sees the one before.
   const mine = state && state.user === userId ? state : null;
   const read = mine?.read ?? null;
   const card = read?.request ? requestCard(read.request, read.papers, read.info, read.asks, read.unread) : null;
   const polls = requestCardPolls(card);
   useEffect(() => {
      if (!polls) {
         checkingSince.current = null;
         return;
      }
      const since = (checkingSince.current ??= Date.now());
      let alive = true;
      let timer = 0;
      const next = () => {
         if (!alive) return;
         timer = window.setTimeout(
            () => {
               if (document.visibilityState === 'visible') void refresh().finally(next);
               else next();
            },
            papersPollMs(Date.now() - since)
         );
      };
      next();
      return () => {
         alive = false;
         window.clearTimeout(timer);
      };
   }, [polls, refresh]);

   return { on: mine ? mine.on : null, read, card, refresh };
}
