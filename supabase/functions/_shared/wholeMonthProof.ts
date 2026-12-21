// What "proof of income" means whenever the AI reads it or asks for it (George 2026-12-02: "sometimes ai is like
// no payslip etc... but it really means only half the payslip is there.. ask for the screenshots of the whole
// month of the gcash or whatever on their app, not just 1 or 2, we want the whole month").
// One rule, pasted into every prompt that judges proof or writes a request for it.

/** The rule, for prompts. */
export const WHOLE_MONTH_RULE = `PROOF = THE WHOLE MONTH. We want to see the whole last month of money coming in, not one or two transactions.
- When you ask for proof, ask for screenshots of their GCash / Maya / bank app history covering the WHOLE last month (scroll down and send every screen, from the 1st to the end of the month; many screenshots are fine), or every payslip of that month (both payslips when paid twice a month). Never ask for just "a screenshot of your last pay".
- When only part of the month is shown (one payslip of two, a few transactions, a cut-off screenshot), that is NOT "no payslip", NOT "no proof" and NOT a mismatch: call it "only part of the month shown" and ask for the rest of the month.`;

