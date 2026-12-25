import posthog from 'posthog-js';

import { type NextStepCard, nextStepEventProps } from '@/lib/nextStepModel';

// Two PostHog events for the "next step" card, so the waiting screens are no longer blind:
//   next_step_shown  the card (home) or the waiting screen showed a state
//   next_step_tap    they tapped its one button
// Properties: stage, whose, step, blocker (their own missing step only), turn, items (a count), slow, where.
// Never a name, an amount or what a paper is called.
const capture = (event: string, card: NextStepCard, where: string) => {
   try {
      posthog.capture(event, nextStepEventProps(card, where));
   } catch {
      // Analytics must never break the screen.
   }
};

export const trackNextStepShown = (card: NextStepCard, where: string) => capture('next_step_shown', card, where);
export const trackNextStepTap = (card: NextStepCard, where: string) => capture('next_step_tap', card, where);
