import { BANK_ALIASES, paidBankOf } from './bankNames.ts';
import { payRouteFrom, where } from './payRouteLine.ts';
import type { TheirBank } from './proofChecks.ts';

// The account THEY say their pay goes into, for the payday check on a proof link (proofChecks.ts paydayChecks).
// A history can come without a bank's name on it; when they told us the bank, that is the one to ask for. Nothing here
// decides or messages anyone.

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Every bank or wallet we know that a text names. */
const banksIn = (said: string): string[] => {
   const w = words(said);
   const found = new Set<string>();
   for (let i = 0; i < w.length; i++)
      for (let n = Math.min(6, w.length - i); n > 0; n--) {
         const run = w.slice(i, i + n).join('');
         const bank = Object.entries(BANK_ALIASES).find(([, names]) => names.includes(run))?.[0];
         if (bank) {
            found.add(bank);
            i += n - 1;
            break;
         }
      }
   return [...found];
};
const ABOUT_PAY = /\b(pay|paid|pays|payroll|salary|salaries|wages?|sahod|sweldo|swelduhan|suweldo|gaji|gajian|account|acct|atm|rekening)\b/i;
/** "Not BPI", "I don't have…", a question back: they name a bank, but not as theirs. */
const NOT_THEIRS = /\b(not|no|don'?t|doesn'?t|didn'?t|isn'?t|never|without|before|old|closed|wala|walang|hindi|di|bukan|tidak)\b|\?/i;

/** The one bank an answer says is theirs: only a bank's name, or one bank in a sentence about pay or an account. Pure. */
export const bankInAnswer = (said: string | null | undefined): string | null => {
   const s = String(said ?? '').trim();
   if (!s) return null;
   const only = paidBankOf(s);
   if (only) return only;
   const banks = banksIn(s);
   return banks.length === 1 && ABOUT_PAY.test(s) && !NOT_THEIRS.test(s) ? banks[0] : null;
};

/** From their answers to our questions (oldest first: the newest wins) and from the saved card. Pure. */
export const theirBankFrom = (answers: Array<string | null | undefined>, payRoute: unknown): TheirBank => {
   const route = payRouteFrom(payRoute);
   const picked = !route || route.where === 'cash' || (route.where === 'bank' && !route.account) ? null : where(route);
   return { answered: answers.map(bankInAnswer).filter(Boolean).pop() ?? null, card: picked };
};
