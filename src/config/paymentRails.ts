/**
 * Cash-in / cash-out rails that are temporarily switched off.
 *
 * Coins.ph was suspended by the Bangko Sentral ng Pilipinas on 2026-09-30 (InstaPay/PESONet
 * blocked transfers to DCPay, its licensed e-money entity), so cash-ins and cash-outs there
 * don't work. Its tile stays visible but greyed out, and all of its steps, guides and videos
 * are kept intact — flip COINS_PH_SUSPENDED back to false to bring everything back as it was.
 */
export const COINS_PH_SUSPENDED = true;

export const COINS_PH_SUSPENDED_TITLE = 'Coins.ph is no longer available';
export const COINS_PH_SUSPENDED_MESSAGE =
   "Coins.ph no longer works with Moodeng. Please use GCrypto (GCash) or PDAX.";
