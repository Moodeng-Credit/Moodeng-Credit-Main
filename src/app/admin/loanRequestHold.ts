// Why a loan request is not on the board yet, in the team's words. Pure. The words live with the Telegram card's, so the
// page and the card can't say two different things.
import { type HoldWords, holdWords as wordsFor } from '../../../supabase/functions/_shared/requestHoldWords';

/** null = not held: lenders can see it. */
export const holdWords = (hold: string | null): HoldWords | null => (hold === null ? null : wordsFor(hold));
