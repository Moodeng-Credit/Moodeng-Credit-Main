// What a borrower SAID they earn a month. users.monthly_income is not always that: after the income questions it holds
// the band we PLACED them in (intake_place: the lower of what they said and what their papers show), while their own
// answer stays in the sign-up answers (pre_screenings.intake.band). Read here, so no line says "they said" about our
// own number. Pure, no imports: the admin pages and the team's post use the same one.

export type PayBand = { lo: number; hi: number | null; label: string };
/** `from`: picked on their profile, or answered in the sign-up questions. */
export type SaidPay = PayBand & { from: 'profile' | 'sign_up' };

/** The bio and the "How much do you earn a month?" card: what they tapped. The codes are dollars, shown to them in pesos. */
const PICKED: Record<string, PayBand> = {
   under_200: { lo: 0, hi: 12_000, label: 'under ₱12k' },
   '200_400': { lo: 12_000, hi: 23_000, label: '₱12k–23k' },
   '400_700': { lo: 23_000, hi: 41_000, label: '₱23k–41k' },
   '700_plus': { lo: 41_000, hi: null, label: '₱41k+' }
};
/** The income questions' bands: written to the profile by us, so never "they said" by themselves. */
const PLACED: Record<string, PayBand> = {
   under_10k: { lo: 0, hi: 10_000, label: 'under ₱10k' },
   '10_14k': { lo: 10_000, hi: 14_000, label: '₱10k–14k' },
   '14_20k': { lo: 14_000, hi: 20_000, label: '₱14k–20k' },
   '20_25k': { lo: 20_000, hi: 25_000, label: '₱20k–25k' },
   '25k_plus': { lo: 25_000, hi: null, label: '₱25k+' }
};
/** pre_screenings.intake.band (intakeCards.ts BANDS) → the same band's code. */
const ANSWERED: Record<string, string> = { u10: 'under_10k', b10: '10_14k', b14: '14_20k', b20: '20_25k', b25: '25k_plus' };

const own = <T>(table: Record<string, T>, key: unknown): T | null =>
   typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;

/** The band a saved code stands for, whoever set it; null for anything else. */
export const claimedIncome = (code: unknown): PayBand | null => own(PICKED, code) ?? own(PLACED, code);

/** The band is ours (what we placed them in), not something they tapped. */
export const isPlacedBand = (code: unknown): boolean => own(PLACED, code) != null;

/**
 * What they said they earn: their sign-up answer when they gave one, else what they tapped on their profile. Null when
 * neither is there, also when the profile only holds our own band: what they said is then not known.
 */
export const saidPay = (monthlyIncome: unknown, signUp: unknown): SaidPay | null => {
   const answers = signUp && typeof signUp === 'object' && !Array.isArray(signUp) ? (signUp as Record<string, unknown>) : {};
   const answered = own(ANSWERED, answers.band);
   if (answered) return { ...PLACED[answered], from: 'sign_up' };
   const picked = own(PICKED, monthlyIncome);
   return picked ? { ...picked, from: 'profile' } : null;
};

/** The same as the code incomeLadder.ts knows ("25k_plus"), for a line that starts from what they said. */
export const saidPayCode = (monthlyIncome: unknown, signUp: unknown): string | null => {
   const said = saidPay(monthlyIncome, signUp);
   if (!said) return null;
   return said.from === 'profile' ? (monthlyIncome as string) : (own(ANSWERED, (signUp as Record<string, unknown>).band) as string);
};

/** Their profile for an AI that reads it as "what they told us": the pay in words, and only when they said it. */
export const withSaidPay = <T extends Record<string, unknown>>(profile: T | null | undefined, signUp: unknown): Record<string, unknown> => {
   const { monthly_income, ...rest }: Record<string, unknown> = profile ?? {};
   const said = saidPay(monthly_income, signUp);
   return { ...rest, ...(said ? { monthly_income: `${said.label} a month` } : {}) };
};

/** The same in words for a row: "₱12k–23k a month", or our own band said as ours. Null when it is no band at all. */
export const saidPayText = (monthlyIncome: unknown, signUp: unknown): string | null => {
   const said = saidPay(monthlyIncome, signUp);
   if (said) return `${said.label} a month`;
   const ours = own(PLACED, monthlyIncome);
   return ours ? `${ours.label} a month (the band we placed them in)` : null;
};
