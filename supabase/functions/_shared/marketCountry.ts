// Moodeng lends only to people from the Philippines and Indonesia (George 2026-12-03, after a borrower in Spain
// with a Spanish ID card got a loan on 2026-11-02 and didn't pay). Filipino workers abroad are welcome: they
// carry a Philippine ID, so the hard rule is the ID's country, never where they are.
//   - ID check (Didit) gives an ID from another country, and none from ours → loans are blocked (DB trigger,
//     migration 20261203070000) and kyc-cross-check reports it once (🔴 outside_market).
//   - Before the call: internet only ever from outside both countries AND a phone number from neither → a
//     pre-screening red flag (no auto ✅; the team asks). An overseas worker with a +63 number passes.
// All pure.

export const MARKET_ID_STATES = ['PHL', 'IDN'] as const;
const MARKET_IP = new Set(['PH', 'ID']);

/** The ID's issuing country (Didit's ISO-3) is set and isn't the Philippines or Indonesia. */
export const idOutsideMarket = (state: string | null | undefined) => {
   const s = (state ?? '').trim().toUpperCase();
   return !!s && !(MARKET_ID_STATES as readonly string[]).includes(s);
};

/** A Philippine (+63 / 09…) or Indonesian (+62 / 08…) phone number. */
export const phoneInMarket = (phone: string | null | undefined) => {
   const d = (phone ?? '').replace(/\D/g, '');
   return /^(63|62)\d{8,}$/.test(d) || /^0[89]\d{8,}$/.test(d);
};

/**
 * Red flag text when everything we know says they live outside both countries, else null. Unknown = no flag:
 * no internet countries logged, or a phone from our countries.
 */
export const outsideMarketFlag = (ipCountries: Array<string | null | undefined>, phone: string | null | undefined): string | null => {
   const seen = [...new Set(ipCountries.map((c) => (c ?? '').trim().toUpperCase()).filter(Boolean))];
   if (!seen.length || seen.some((c) => MARKET_IP.has(c))) return null;
   if (phoneInMarket(phone)) return null;
   const digits = (phone ?? '').replace(/\D/g, '');
   return `outside the Philippines and Indonesia: internet only from ${seen.slice(0, 3).join(', ')}${digits ? `, phone +${digits.slice(0, 3)}…` : ', no phone from our countries'} — ask where they're from and which ID they have (only a Philippine or Indonesian ID can borrow)`;
};
