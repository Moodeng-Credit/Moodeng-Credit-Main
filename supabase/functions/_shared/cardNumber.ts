// A payment card number typed where a bank account number belongs. On 2026-11-30 a borrower cashed out
// ₱1,588 to MariBank with their card number; the bank rejected it and the USDC sat with Stableyard.
// Mirrored in src/lib/cardNumber.ts (the app blocks it before the quote; bank_create refuses it too).

/** Luhn checksum, the check digit every Visa/Mastercard/JCB/Amex/UnionPay card number carries. */
export function luhnOk(digits: string): boolean {
   let sum = 0;
   for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) {
         d *= 2;
         if (d > 9) d -= 9;
      }
      sum += d;
   }
   return sum % 10 === 0;
}

// Card network prefixes: Visa 4, Mastercard 51–55 / 2221–2720, Amex 34/37, JCB 35, Discover 6011/65, UnionPay 62.
const CARD_PREFIX = /^(4|5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720|3[47]|35|6011|65|62)/;

/** True when the digits look like a debit/credit card number rather than a bank account number. */
export function looksLikeCardNumber(input: string): boolean {
   const digits = input.replace(/\D/g, '');
   if (digits.length < 15 || digits.length > 19) return false;
   return CARD_PREFIX.test(digits) && luhnOk(digits);
}
