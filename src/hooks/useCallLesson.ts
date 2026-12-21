import { useQuery } from '@tanstack/react-query';

import { type CallLessonState, fetchCallLesson } from '@/lib/callLesson';

export const CALL_LESSON_QUERY_KEY = 'call-lesson';

/** The call_lesson switch + this person's progress. `userId` null = no call (signed out). Fails to {on:false}. */
export function useCallLesson(userId: string | null | undefined): { state: CallLessonState | undefined; isLoading: boolean } {
   const { data, isLoading } = useQuery({
      queryKey: [CALL_LESSON_QUERY_KEY, userId ?? null],
      queryFn: fetchCallLesson,
      enabled: Boolean(userId),
      staleTime: 60_000,
      retry: false
   });
   return { state: data, isLoading: Boolean(userId) && isLoading };
}
