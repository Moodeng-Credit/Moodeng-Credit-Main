import { useQuery } from '@tanstack/react-query';

import { fetchSecondContactAsksMe } from '@/lib/secondContact';

/**
 * Ask "Which do you use most?" at the end of the loan request? `userId` null = do not ask the server. Still loading or an
 * error reads as "no": the question never holds a request up.
 */
export function useSecondContactAsk(userId: string | null | undefined): boolean {
   const { data } = useQuery({
      queryKey: ['second-contact-asks-me', userId ?? null],
      queryFn: fetchSecondContactAsksMe,
      enabled: Boolean(userId),
      staleTime: 0,
      retry: false
   });
   return data === true;
}
