// "The wallet covers it" means the wallet really holds the amount: Pay sends exactly what is owed, so a wallet
// half a cent under makes the send fail. (It used to forgive half a cent: Dec 2026 a wallet at 16.4984 for a
// 16.50 loan was shown as funded and could not pay.) One micro-USDC of slack for floating-point noise only.
export const FUNDED_EPS = 0.000001;

// What the wallet is missing for `need`, rounded UP to the next cent (16.0115 missing → ask 16.02, never
// 16.01). The tiny epsilon keeps an exact 16.00 from becoming 16.01.
export const missingCents = (need: number, have: number) => (have + FUNDED_EPS >= need ? 0 : Math.ceil((need - have) * 100 - 1e-6) / 100);
