import { useCallComesFirst } from '@/hooks/useCallComesFirst';
import { useNextStep } from '@/hooks/useNextStep';

import { boardStatusCard, type NextStepCard, nextStepCard } from '@/lib/nextStepModel';
import type { User } from '@/types/authTypes';

/**
 * The "next step" card where a page used to say "Step 2 of 3" in words of its own (request board, repay): while they are
 * not through sign-up yet, or their ID is checked but the call still comes first. Everyone else is not even asked.
 * `soon`: not known yet, so the page keeps the place empty instead of showing the older words for a moment.
 * card null and not soon = the card is off or has nothing to say: the page's own words, as before.
 */
export function useNextStepInstead(
   user: User | null | undefined,
   journey: { isLoading: boolean; onboarding: boolean },
   enabled: boolean
): { card: NextStepCard | null; soon: boolean } {
   const { callFirst } = useCallComesFirst(enabled ? user : null);
   const asks = enabled && Boolean(user?.id) && !journey.isLoading && (journey.onboarding || callFirst);
   const { read, settled } = useNextStep(asks ? user?.id : null);
   const card = asks ? boardStatusCard(nextStepCard(read), journey.onboarding) : null;
   return { card, soon: asks && !card && !settled };
}
