import { useSyncExternalStore } from 'react';

import { getCardSwitches, subscribeCardSwitches } from '@/lib/cardSwitches';

/**
 * Cards v2 (the painted "cards v2" look for the limit, spin, medal, earn, which-loan and fee cards) is a runtime
 * switch: telegram_bot_settings `cards_v2` off | test | on (+ cards_v2_test_user_ids), read once per signed-in
 * person (src/lib/cardSwitches.ts). VITE_CARDS_V2=true at build time still forces it on for everyone.
 * Off = today's markup, unchanged. Presentation only: every data path, rule, analytics event and test id stays
 * where it was. Read at call time (not at import), so tests can stub it.
 */
export const isCardsV2Enabled = (): boolean => import.meta.env.VITE_CARDS_V2 === 'true' || getCardSwitches().cardsV2;

/** isCardsV2Enabled for a component: re-renders when the switch's answer arrives. Call it before any early return. */
export const useCardsV2Enabled = (): boolean => useSyncExternalStore(subscribeCardSwitches, isCardsV2Enabled, isCardsV2Enabled);
