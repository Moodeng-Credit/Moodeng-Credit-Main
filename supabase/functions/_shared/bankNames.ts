// The banks and wallets we know by name. Pure, no imports: proofChecks.ts uses it, and the admin pages load that file.

/** Each bank or wallet and the names it goes by (lower case, letters and digits only). */
export const BANK_ALIASES: Record<string, readonly string[]> = {
   BPI: ['bpi', 'bankofthephilippineislands', 'bankofthephilislands', 'bpifamily', 'bpidirect'],
   BDO: ['bdo', 'bancodeoro', 'bdounibank', 'bdonetworkbank'],
   Metrobank: ['metrobank', 'metropolitanbank', 'metropolitanbankandtrust', 'mbtc'],
   PNB: ['pnb', 'philippinenationalbank'],
   RCBC: ['rcbc', 'rizalcommercialbanking', 'rizalcommercial', 'diskartech'],
   Landbank: ['landbank', 'lbp', 'landbankofthephilippines'],
   UnionBank: ['unionbank', 'unionbankofthephilippines', 'ubp'],
   'Security Bank': ['securitybank', 'secbank'],
   EastWest: ['eastwest', 'eastwestbank', 'ewb', 'komo'],
   Chinabank: ['chinabank', 'chinabankingcorporation', 'chinabankingcorp', 'cbc'],
   GCash: ['gcash', 'gxi', 'gxchange', 'globefintech', 'gsave'],
   Maya: ['maya', 'paymaya', 'mayabank', 'mayawallet', 'mayasavings']
};
export const NO_BANK = new Set(['none', 'na', 'nil', 'null', 'unknown', 'cash', 'notprinted', 'notstated', 'wala']);
export const plainName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The bank a name means, or null when unknown, empty, "None", "N/A" or "Cash". Pure. */
export const bankOf = (name: string | null | undefined): string | null => {
   const raw = String(name ?? '').toLowerCase();
   const n = plainName(raw);
   if (n.length < 2 || NO_BANK.has(n)) return null;
   // A short name only as a word of its own ("BPI Savings", "BDO Unibank"); a long one anywhere ("Banco de Oro Inc").
   const words = new Set(raw.split(/[^a-z0-9]+/).filter(Boolean));
   for (const [bank, names] of Object.entries(BANK_ALIASES))
      if (names.some((a) => n === a || words.has(a) || (a.length >= 6 && n.includes(a)))) return bank;
   return null;
};
/** Words that go with a bank's name and name nobody else. */
const BANK_FILLER = new Set(
   `bank banks banking unibank universal commercial savings saving current payroll account accounts acct atm card sa ca no number
   corp corporation inc incorporated co company trust and the of philippines philippine phils phil ph islands network digital
   mobile wallet ewallet e app mynt xchange fintech globe smart by via to thru through transfer deposit credit credited direct online`.split(
      /\s+/
   )
);
/**
 * The bank a payslip's "paid to" names: only when the whole text is one bank or wallet we know, give or take the words that
 * go with it ("BDO Unibank, Inc.", "GCash (Mynt)", "BPI Makati Branch"). "Maya Santos", "Maya's Kitchen" and "CBC Manpower
 * Services" are a person and employers; "BDO / GCash" names two: null, as for a bank we do not know. Pure.
 */
export const paidBankOf = (name: string | null | undefined): string | null => {
   const words = String(name ?? '')
      .toLowerCase()
      .replace(/\b[a-z]+\s+branch\b/g, ' ')
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !/\d/.test(w) && !/^x+$/.test(w));
   const found = new Set<string>();
   for (let i = 0; i < words.length; ) {
      let took = 0;
      for (let n = Math.min(6, words.length - i); n > 0 && !took; n--) {
         const run = words.slice(i, i + n).join('');
         const bank = Object.entries(BANK_ALIASES).find(([, names]) => names.includes(run))?.[0];
         if (bank) {
            found.add(bank);
            took = n;
         }
      }
      if (!took && !BANK_FILLER.has(words[i])) return null;
      i += took || 1;
   }
   return found.size === 1 ? [...found][0] : null;
};
