// What the wallet is missing for `need`, rounded UP to the next cent. Within half a cent counts as covered
// (same as hasEnoughToRepay on the Repay page); the tiny epsilon keeps an exact 16.00 from becoming 16.01.
export const missingCents = (need: number, have: number) => (have + 0.005 >= need ? 0 : Math.ceil((need - have) * 100 - 1e-6) / 100);
