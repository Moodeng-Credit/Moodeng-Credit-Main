// The payment apps of a "repay from abroad" offer, as people know them. Binance P2P has its own spelling for each
// ("Gcash", "Banco De Oro (BDO)"); a borrower should read the name on their own phone, and see the real logo where the
// app has one (George, 2027-01-01: "make sure you have the correct logos"). The name sent back to the server is always
// Binance's own: this is for showing only.
//
// A logo is shown ONLY for a brand whose real mark is already in the app (ProviderLogos.tsx). No mark is drawn by guess:
// a wrong logo is worse than a plain name.

const NAMES: Record<string, string> = {
   Gcash: 'GCash',
   GCash: 'GCash',
   Paymaya: 'Maya',
   PayMaya: 'Maya',
   Maya: 'Maya',
   'GoTyme Bank': 'GoTyme',
   'SEA Bank': 'SeaBank',
   'ShopeePay-SEA': 'ShopeePay',
   'Bank of the Philippine Islands (BPI)': 'BPI',
   'Banco De Oro (BDO)': 'BDO',
   'UnionBank of the Philippines': 'UnionBank',
   'Philippines National Bank (PNB)': 'PNB',
   'Rizal Commercial Banking Corporation': 'RCBC',
   'CIMB Philippines': 'CIMB',
   'M Pay': 'MPay',
   MPay: 'MPay',
   WeChat: 'WeChat Pay'
};

export type PayAppLogo = 'gcash';
const LOGOS: Record<string, PayAppLogo> = { GCash: 'gcash' };

/** The name to show for one of Binance's payment method names; an unknown one is shown as it is. */
export const payAppName = (binanceName: string): string => NAMES[binanceName] ?? binanceName;

/** The logo we really have for it, or none. */
export const payAppLogo = (binanceName: string): PayAppLogo | null => LOGOS[payAppName(binanceName)] ?? null;
