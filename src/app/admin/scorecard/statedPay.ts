import { type BandId, bandOfPhp, BANDS } from '@/lib/intake/cards';
import { PAY_APART_SHARE } from '@/lib/payRoute';

// What they said they earn, next to what a paper shows (George 2027-01-02: "stated income vs verifiable income"). A line to read on "What lands" in the pay
// box, only when the two are not the same. The sum goes on using the paper. Team only, display only: no stored number, rule, limit or decision reads it.
// Pure: no I/O, no clock.
//
// What they said = the band they tapped in the interview. Nothing writes over it, so it is their first answer, also when they agreed later that the papers
// are right. Without one, the amount they typed on "Your pay".

export type StatedPay = { text: string; from: 'interview' | 'Your pay' };

const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const bandOf = (v: unknown): BandId | null => (typeof v === 'string' && v in BANDS ? (v as BandId) : null);

/** "under ₱10,000", "₱20,000 to ₱25,000", "more than ₱25,000". */
function bandText(id: BandId): string {
   const { lo, hi } = BANDS[id];
   return hi == null ? `more than ${peso(lo)}` : lo === 0 ? `under ${peso(hi)}` : `${peso(lo)} to ${peso(hi)}`;
}

/** What they answered when they were shown the difference: on the income card, or in the interview. */
const THEN: Record<string, string> = {
   proof_right: ', then agreed the papers are right',
   other_account: '; they say the rest is in another account',
   cash: '; they say the rest comes in cash',
   sales: '; they say the first figure was sales'
};

/**
 * `landsPhp` = the month of pay a paper shows. `intake` = the income cards as sent (pre_screenings.intake); `checkin` = loan_checkin, for the band when
 * that was not loaded. `gap` = the answer they gave in the interview (admin_user_dossier user.income_gap), for when the card has none. `typedPhp` = what lands, as typed on "Your pay". null = the two agree, or they never said. Pure.
 */
export function statedPayOf(
   landsPhp: number,
   { intake, checkin, gap, typedPhp }: { intake?: unknown; checkin?: unknown; gap?: unknown; typedPhp?: number | null }
): StatedPay | null {
   const cards = obj(intake);
   const band = bandOf(cards.band) ?? bandOf(obj(obj(checkin).sign_up).band);
   if (band) {
      if (bandOfPhp(landsPhp) === band) return null;
      // After "another account" the card comes once more: the newer answer is the one that stands, unless there is none.
      const then = [obj(cards.mismatch2).v, obj(cards.mismatch).v, obj(gap).v].map((v) => THEN[String(v)]).find(Boolean) ?? '';
      return { text: `They said ${bandText(band)} a month${then}.`, from: 'interview' };
   }
   if (!typedPhp || Math.abs(landsPhp - typedPhp) <= typedPhp * PAY_APART_SHARE) return null;
   return { text: `They said ${peso(typedPhp)} a month.`, from: 'Your pay' };
}
