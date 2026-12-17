import { useCallback } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import { fetchMyVideoQuestions, type MyVideoQuestions, videosDue } from '@/lib/videoQuestions';

const KEY = 'my-video-questions';

/**
 * Surprise video questions still to do? `userId` null = do not ask the server. An error reads as "no".
 * markDone: they just finished, so nothing on this page asks again before the server is asked again.
 */
export function useVideoQuestions(userId: string | null | undefined): { due: boolean; isLoading: boolean; markDone: () => void } {
   const client = useQueryClient();
   const { data, isLoading } = useQuery({
      queryKey: [KEY, userId ?? null],
      queryFn: fetchMyVideoQuestions,
      enabled: Boolean(userId),
      staleTime: 0,
      retry: false
   });
   const markDone = useCallback(() => {
      const done: MyVideoQuestions = { on: true, state: 'done' };
      client.setQueryData([KEY, userId ?? null], done);
   }, [client, userId]);
   return { due: videosDue(data), isLoading: Boolean(userId) && isLoading, markDone };
}
