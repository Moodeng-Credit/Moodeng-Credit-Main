// Cash out to a Philippine bank: the rules, in one place. The server (stableyard-deposit-address/cashOut.ts) decides
// with them; the app (src/lib/pesoCashOut.ts) uses the same file to tell people sooner. Everything here is pure.
//
// Why they exist (164 tries by 21 people, November and December 2026): people typed their phone number or their card
// number where the account number goes, and the pesos came back a day later. Every payout that began from a bank QR
// arrived, because the QR carries the right number.
import { looksLikeCardNumber } from './cardNumber.ts';

export const MIN_PHP = 50;
/** Under Stableyard's ~$500 a transaction, with room for the rate to move. */
export const MAX_PHP = 25_000;
/**
 * What this cash-out costs, all in, against the market rate: the middle of 42 real prices (2.2% to 3.9%, ₱500 and up).
 * Stableyard's 0.5%, their bank partner's fee and the exchange rate they give. None of it is Moodeng's. Only for an
 * estimate; the price itself says the real cost.
 */
export const PESO_CASHOUT_COST_SHARE = 0.028;

/** E-wallets in Stableyard's "bank" list. Not offered: they are not a stable way to get pesos (Stableyard, 2026-11-07). */
export const EWALLET_NAME =
   /GCASH|MAYA PHILIPPINES|GRABPAY|SHOPEEPAY|COINS\.PH|PALAWANPAY|TAYOCASH|TOKTOKWALLET|STARPAY|MARCOPAY|LULU MONEY|BANANAPAY|LAZADA WALLET|OMNIPAY|PAY MONGO|SPEEDYPAY|TRAXIONPAY|JUANCASH|I-REMIT|USSC|BAYAD|NATIONLINK|PDAX/i;

export type Bank = { code: string; name: string };

/** The banks out of Stableyard's answer, e-wallets left out. */
export const banksIn = (data: unknown): Bank[] => {
   const list = (data as { banks?: unknown } | null)?.banks;
   if (!Array.isArray(list)) return [];
   return list
      .map((b) => ({ code: String(b?.code ?? '').trim(), name: String(b?.name ?? '').trim() }))
      .filter((b) => b.code && b.name && !EWALLET_NAME.test(b.name));
};

// ── The account number ───────────────────────────────────────────────────────────────────────────────────────────

/** What is left of a typed number: no spaces, no dashes, no leading +. */
export const cleanAccountNumber = (typed: string): string => typed.replace(/[\s-]/g, '').replace(/^\+/, '');

/** 09171234567, 639171234567, +63 917 123 4567 and 9171234567 are one phone: 9171234567. Null = not a PH mobile. */
const mobileCore = (value: string): string | null => /^(?:0|63|0063)?(9\d{9})$/.exec(value.replace(/\D/g, ''))?.[1] ?? null;

/** 11 digits starting 09, or 12 digits starting 639 (with or without the +). */
export const looksLikeMobile = (typed: string): boolean => /^(09\d{9}|639\d{9})$/.test(cleanAccountNumber(typed));

/** Is this one of their own phone numbers, however either of the two is written? */
export const isOwnPhone = (typed: string, phones: ReadonlyArray<string | null | undefined>): boolean => {
   const number = cleanAccountNumber(typed);
   if (!/^\d{7,}$/.test(number)) return false;
   const core = mobileCore(number);
   return phones.some((phone) => {
      const own = String(phone ?? '').replace(/\D/g, '');
      if (own.length < 7) return false;
      return own === number || (core !== null && core === mobileCore(own));
   });
};

export type AccountNumberProblem = 'not_digits' | 'length' | 'card_number' | 'own_phone' | 'looks_like_mobile';

/** What is wrong with this account number, the hardest stop first. Null = nothing. */
export const accountNumberProblem = (typed: string, phones: ReadonlyArray<string | null | undefined> = []): AccountNumberProblem | null => {
   const number = cleanAccountNumber(typed);
   if (!/^\d+$/.test(number)) return 'not_digits';
   if (number.length < 6 || number.length > 20) return 'length';
   if (looksLikeCardNumber(number)) return 'card_number';
   if (isOwnPhone(number, phones)) return 'own_phone';
   if (looksLikeMobile(number)) return 'looks_like_mobile';
   return null;
};

/** In fours, to compare with the bank app digit by digit. */
export const inFours = (number: string): string => number.replace(/(\d{4})(?=\d)/g, '$1 ');

// ── The amount ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The most whole pesos this wallet can pay, from one price: pesos × what they have ÷ what that price needed, rounded
 * down, minus 1 peso for safety. Null = less than the least that can be sent.
 */
export const largestThatFits = (pesos: number, spendable: number, required: number): number | null => {
   if (![pesos, spendable, required].every((n) => Number.isFinite(n) && n > 0)) return null;
   const most = Math.min(MAX_PHP, Math.floor((pesos * spendable) / required) - 1);
   return most >= MIN_PHP ? most : null;
};

const cents = (usd: number) => Math.round(usd * 100) / 100;
export type Cost = { pesos: number; usd: number };

/** About what cashing out this many dollars costs: whole pesos, and dollars to the cent. */
export const estimateCost = (usd: number, pesoPerUsd: number): Cost => ({
   pesos: Math.round(usd * PESO_CASHOUT_COST_SHARE * pesoPerUsd),
   usd: cents(usd * PESO_CASHOUT_COST_SHARE)
});

/** What THIS price costs against the market rate. Null without a market rate: no guess. Never below zero. */
export const costOfPrice = (usdc: number, pesos: number, marketRate: number | null | undefined): Cost | null => {
   if (![usdc, pesos, marketRate].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return null;
   const rate = marketRate as number;
   return { pesos: Math.max(0, Math.round(usdc * rate - pesos)), usd: Math.max(0, cents(usdc - pesos / rate)) };
};

/** "All of it", the first guess: today's rate less the usual cost. The price that comes back corrects it, once. */
export const guessAll = (spendable: number, pesosPerUsdc: number): number | null =>
   largestThatFits(Math.max(0, spendable * pesosPerUsdc * (1 - PESO_CASHOUT_COST_SHARE)), 1, 1);

/** "All of it", after the first price: the amount to ask again for, or null when the first one is right already. */
export const correctedAll = (pesos: number, spendable: number, required: number): number | null => {
   const fits = largestThatFits(pesos, spendable, required);
   if (fits === null || fits === pesos) return null;
   // Too much for the wallet, or more than 1% would be left behind.
   return required > spendable || fits > pesos * 1.01 ? fits : null;
};

// ── What became of a payout ──────────────────────────────────────────────────────────────────────────────────────

export type PayoutRead = {
   id?: string | null;
   status?: string | null;
   offrampStatus?: string | null;
   operationalState?: string | null;
   operationalReasonCode?: string | null;
   refundSummary?: { status?: string | null } | null;
   failure?: { code?: string | null; message?: string | null } | null;
};

/**
 * succeeded: the pesos arrived · failed: refused, the USDC is on its way back · refunded: it is back in the wallet ·
 * on_hold: Stableyard has to step in, never retry or replace it · expired: a price nobody paid in time · pending.
 */
export type PayoutOutcome = 'succeeded' | 'failed' | 'refunded' | 'on_hold' | 'expired' | 'pending';

/** `status` alone is not the answer: it can say "succeeded" for pesos that were refunded, or "accepted" after they failed. */
export const payoutOutcome = (p: PayoutRead | null | undefined): PayoutOutcome => {
   if (!p) return 'pending';
   const off = p.offrampStatus ?? '';
   if (off === 'refunded' || p.refundSummary?.status === 'refunded') return 'refunded';
   // "Operational recovery never regresses a succeeded Payment": pesos that arrived stay arrived.
   if (off === 'succeeded') return 'succeeded';
   if (p.operationalState === 'requires_intervention') return 'on_hold';
   if (off === 'failed' || off === 'refunding') return 'failed';
   if (p.status === 'succeeded') return 'succeeded';
   if (['expired', 'cancelled', 'canceled', 'failed'].includes(p.status ?? '')) return 'expired';
   return 'pending';
};

/**
 * Is a payout whose USDC was SENT over, so the next one may start? A sent one that reads "expired" is not: the USDC
 * reached them after the price ran out and nobody has said yet where it goes.
 */
export const payoutIsOver = (outcome: PayoutOutcome): boolean => outcome === 'succeeded' || outcome === 'refunded' || outcome === 'failed';

/**
 * Stableyard's own words, safe to show and to keep: links out, long numbers cut to their last four, one short line. Their
 * name is out too: borrowers know them as "the bank partner".
 */
export const cleanReason = (message: unknown): string | null => {
   if (typeof message !== 'string') return null;
   const text = message
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\d(?:[\s-]?\d){5,}/g, (number) => `••${number.replace(/\D/g, '').slice(-4)}`)
      .replace(/stableyard/gi, 'the bank partner')
      .replace(/\s+/g, ' ')
      .trim();
   return text ? text.slice(0, 200) : null;
};

/** Why it failed: their message, or their code in words. */
export const failureReason = (p: PayoutRead | null | undefined): string | null =>
   cleanReason(p?.failure?.message) ?? cleanReason(String(p?.failure?.code ?? '').replace(/_/g, ' '));

// ── Another ID ───────────────────────────────────────────────────────────────────────────────────────────────────

export type IdRefusal = { reason: 'unsupported_document_type'; accepted: string[] } | { reason: 'identity_data_missing' };

const DOCUMENT_NAMES: Record<string, string> = {
   passport: 'passport',
   national_id: 'national ID',
   identity_card: 'national ID',
   driver_license: "driver's license",
   drivers_license: "driver's license",
   driving_license: "driver's license",
   residence_permit: 'residence permit'
};

/** An object under `key`, wherever Stableyard put it (the payment, its next action, the error's details). */
const findObject = (data: unknown, key: string, depth = 0): Record<string, unknown> | null => {
   if (!data || typeof data !== 'object' || depth > 6) return null;
   const own = (data as Record<string, unknown>)[key];
   if (own && typeof own === 'object' && !Array.isArray(own)) return own as Record<string, unknown>;
   for (const value of Object.values(data as Record<string, unknown>)) {
      const found = findObject(value, key, depth + 1);
      if (found) return found;
   }
   return null;
};

/** Does this answer ask for another ID? */
export const asksForAnotherId = (data: unknown): boolean => findObject(data, 'nextAction')?.type === 'reverify_identity';

/** Why, in any of their answers that says so. Without a reason: something on the ID could not be read. */
export const idRefusalFrom = (...answers: unknown[]): IdRefusal => {
   for (const answer of answers) {
      const why = findObject(answer, 'reverification');
      if (!why) continue;
      const accepted = (Array.isArray(why.acceptedDocumentTypes) ? why.acceptedDocumentTypes : [])
         .filter((type): type is string => typeof type === 'string' && type.length > 0)
         .map((type) => DOCUMENT_NAMES[type.toLowerCase()] ?? type.toLowerCase().replace(/_/g, ' '));
      if (why.reason === 'unsupported_document_type' && accepted.length)
         return { reason: 'unsupported_document_type', accepted: [...new Set(accepted)] };
      return { reason: 'identity_data_missing' };
   }
   return { reason: 'identity_data_missing' };
};

// ── A bank QR ────────────────────────────────────────────────────────────────────────────────────────────────────

export type QrAccount = { bankCode: string; bankName: string; accountNumber: string; accountName: string | null; inBankList: true };

const words = (name: string) =>
   name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * The account a QR names, from Stableyard's decode answer (field names: their published API, DecodeQrResponse). Null =
 * no number, no bank, or a bank we can not pay (not in the list, or an e-wallet): then the person types it.
 */
export const accountFromQr = (answer: unknown, banks: ReadonlyArray<Bank>): QrAccount | null => {
   const data = (answer ?? {}) as {
      accountNumber?: unknown;
      manualBankTransfer?: { bankCode?: unknown; accountNumber?: unknown; accountHolderName?: unknown } | null;
      qrInfo?: { beneficiaryName?: unknown; bank?: { code?: unknown; name?: unknown } | null } | null;
   };
   const manual = data.manualBankTransfer;
   const accountNumber = cleanAccountNumber(text(manual?.accountNumber) || text(data.accountNumber));
   if (!/^\d+$/.test(accountNumber)) return null;

   const qrName = text(data.qrInfo?.bank?.name);
   if (EWALLET_NAME.test(qrName)) return null;
   const codes = [text(manual?.bankCode), text(data.qrInfo?.bank?.code)].filter(Boolean);
   const bank =
      codes.map((code) => banks.find((b) => b.code === code)).find(Boolean) ??
      // Their QR reader and their bank list may write a bank's code differently. The very same name is the same bank.
      (qrName ? banks.find((b) => words(b.name) === words(qrName)) : undefined);
   if (!bank || EWALLET_NAME.test(bank.name)) return null;

   const name = (text(manual?.accountHolderName) || text(data.qrInfo?.beneficiaryName)).replace(/\s+/g, ' ');
   // A name with stars in it is a hidden one: no use to the bank, so the person types it.
   return {
      bankCode: bank.code,
      bankName: bank.name,
      accountNumber,
      accountName: name.length >= 2 && !name.includes('*') ? name.slice(0, 100) : null,
      inBankList: true
   };
};
