import { beforeEach } from 'vitest';

import { CARD_SWITCHES_OFF, setCardSwitches } from '@/lib/cardSwitches';

// Import for its side effect. The raise amounts are hidden by default (src/lib/raiseAmountHidden.ts); a suite that
// covers the screens WITH the amounts (the server answered raise_amount_hidden false) starts every test there.
// The hidden side, every rule and state: raiseAmountHiddenSweep.test.ts.
beforeEach(() => setCardSwitches({ ...CARD_SWITCHES_OFF, raiseAmountHidden: false }));
