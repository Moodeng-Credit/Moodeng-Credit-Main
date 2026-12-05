// GCrypto: they type the USDC amount to buy, so they get exactly that much USDC (GCash's price spread comes out of
// their pesos, not the USDC). Sending it out costs 0.01 USDC (the "Network Fee" on GCrypto's send screen), and GCrypto
// won't send less than 1 USDC. So: what's left to pay + the 0.01 fee, at least 1.01 (owner 2026-12-05).
export const GCRYPTO_SEND_FEE = 0.01;
export const GCRYPTO_MIN_SEND = 1;
export const suggestedBuyAmount = (shortfall: number) =>
   Math.max(GCRYPTO_MIN_SEND + GCRYPTO_SEND_FEE, Math.round((shortfall + GCRYPTO_SEND_FEE) * 100) / 100);
