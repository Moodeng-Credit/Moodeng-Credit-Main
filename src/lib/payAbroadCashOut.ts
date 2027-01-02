// Cash out abroad, the app's side: a borrower who is abroad turns the USDC in their Moodeng wallet into the money of the
// country they are in (supabase/functions/_shared/payAbroadCashOut.ts has the steps). Their card on the Withdraw screen and
// the team's boxes on Admin → Repay from abroad both read from here.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import {
   type CashCard,
   cashNumberProblem,
   type CashProblem,
   type CashState,
   paidByPhone
} from '../../supabase/functions/_shared/payAbroadCashOut';

export type { CashCard, CashProblem, CashState };
export { cashNumberProblem, paidByPhone };

const call = async <T>(body: Record<string, unknown>): Promise<T | null> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('stableyard-deposit-address', { body });
      return error ? null : (data as T);
   } catch {
      return null;
   }
};

// --- the borrower ------------------------------------------------------------------------------------------------------

/** Their card right now; null = could not ask (keep what is on the screen). */
export const loadCashCard = async (): Promise<CashCard | null> =>
   (await call<{ card?: CashCard }>({ payAbroadMine: 'cash_card' }))?.card ?? null;

export type AskInput = { usd: string; app: string; name: string; number: string };

/** Why an ask was not taken, in the borrower's words. */
export const ASK_WHY: Record<string, string> = {
   bad_amount: 'Type an amount between $5 and $100.',
   over_balance: 'That is more than is in your wallet.',
   no_app: 'Choose where you want to be paid.',
   no_name: 'Type the name on your account.',
   no_number: 'Type the number of your account.',
   bad_mobile: 'That is not a full mobile number. It has 11 digits and starts with 09.',
   bad_account: 'That does not look like a bank account number. Copy it from your bank app, not your phone or card number.',
   running: 'You already have a cash-out running.',
   binance_down: 'We could not check the price just now. Try again in a minute.',
   not_offered: 'Nobody can pay into that app right now. Choose another one or try later.'
};

const digitsOf = (fiat: string, number: string): string => {
   const bare = number.replace(/[\s().+_-]/g, '').toLowerCase();
   // 0917…, 63917… and 917… are one phone.
   return fiat === 'PHP' ? bare.replace(/^(?:0|63)(?=9\d{9}$)/, '') : bare;
};
/** The number typed twice, like a password: spaces, dashes and +63 or 0 in front make no difference. */
export const sameNumber = (fiat: string, first: string, second: string): boolean =>
   digitsOf(fiat, first) !== '' && digitsOf(fiat, first) === digitsOf(fiat, second);

/** The number in groups, to read it against their own app. Abroad it stays as they typed it. */
export const readableNumber = (fiat: string, app: string, number: string): string => {
   if (fiat !== 'PHP') return number.trim();
   const digits = digitsOf(fiat, number);
   return paidByPhone(fiat, app) ? `0${digits}`.replace(/^(\d{4})(\d{3})(\d{4})$/, '$1 $2 $3') : digits.replace(/(\d{4})(?=\d)/g, '$1 ');
};

/** They ask: nothing moves yet. Returns the card to show next, or the reason in words. */
export const askCashOut = async (input: AskInput, least = 5): Promise<{ card: CashCard } | { error: string }> => {
   const got = await call<{ ok?: boolean; card?: CashCard; why?: string }>({ payAbroadMine: 'cash_ask', ...input });
   if (got?.ok && got.card) return { card: got.card };
   if (got?.why === 'bad_amount' && least !== 5) return { error: `Type an amount between $${least} and $100.` };
   return { error: ASK_WHY[got?.why ?? ''] ?? 'That did not work. Try again.' };
};

/**
 * Their USDC is sent: tell the server the transaction. Base can take a few seconds to show it, so "not yet" is asked again
 * for about a minute. 'ok' = locked; 'later' = sent but not seen yet (the server keeps looking); 'bad' = it is not the payment.
 */
export const reportSent = async (
   id: string,
   txHash: string,
   wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
): Promise<'ok' | 'later' | 'bad'> => {
   for (let i = 0; i < 12; i += 1) {
      const got = await call<{ ok?: boolean; why?: string }>({ payAbroadMine: 'cash_sent', id, txHash });
      if (got?.ok) return 'ok';
      if (got?.why === 'bad_payment' || got?.why === 'used' || got?.why === 'no_order') return 'bad';
      await wait(5000);
   }
   return 'later';
};

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];
export type ProofResult = 'ok' | 'too_big' | 'wrong_type' | 'failed';

/** "I got it": their screenshot goes to their own folder, then the team is told. */
export const sendProof = async (id: string, file: File): Promise<ProofResult> => {
   if (file.size > MAX_PROOF_BYTES) return 'too_big';
   if (file.type && !PROOF_TYPES.includes(file.type)) return 'wrong_type';
   try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (!userId) return 'failed';
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'proof';
      const path = `${userId}/pay-abroad/${crypto.randomUUID()}-${safeName}`;
      const { error } = await supabase.storage
         .from('income-docs')
         .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
      if (error) return 'failed';
      return (await call<{ ok?: boolean }>({ payAbroadMine: 'cash_got', id, path }))?.ok === true ? 'ok' : 'failed';
   } catch {
      return 'failed';
   }
};

// --- the team ----------------------------------------------------------------------------------------------------------

export type TeamCashOut = {
   id: string;
   user_id: string;
   status: CashState;
   problem: CashProblem | null;
   fiat: string;
   usd: number | string;
   app: string;
   /** The BORROWER's own account: what the team gives the buyer in Binance. Gone once the cash-out is closed. */
   pay_to_name: string | null;
   pay_to_number: string | null;
   local_amount: number | string | null;
   extra_usd: number | string | null;
   buyer: string | null;
   adv_no: string | null;
   /** How far their USDC is on its way to being USDT in Binance. Null = it went to the float wallet. */
   coin_state?: string | null;
   coin_error?: string | null;
   /** The program could not do it: a person has to, in Binance. */
   coin_person_at?: string | null;
   pay_minutes: number | null;
   tx_hash: string | null;
   binance_status: string | null;
   name: string;
   /** Their Moodeng wallet: where their USDC goes back to when a cash-out is stopped. */
   wallet: string | null;
   proofUrl: string | null;
   minutesLeft: number | null;
   /** It waits for its turn behind this person: a sale of the same amount with the only buyer. */
   waitsFor?: string | null;
   created_at: string;
   updated_at: string;
};

/** The cash-outs, and whether Binance shows the sale's steps by itself (the reading key is linked and answers). */
export const loadCashOuts = async (): Promise<{ cashOuts: TeamCashOut[]; auto: boolean }> => {
   const got = await call<{ cashOuts?: TeamCashOut[]; binance?: { linked?: boolean; ok?: boolean | null } }>({ payAbroad: 'cash_orders' });
   if (!got) throw new Error('The cash-outs could not be read. Try again.');
   // A server that does not know cash-outs yet answers without the list: that is "none", not an error on the team's page.
   return { cashOuts: Array.isArray(got.cashOuts) ? got.cashOuts : [], auto: Boolean(got.binance?.linked && got.binance.ok !== false) };
};

const MOVE_WHY: Record<string, string> = {
   not_allowed: 'That step does not come next for this cash-out.',
   no_problem: 'Say what is wrong first.',
   changed: 'It changed a moment ago. Look again.',
   waits: 'The only buyer is busy with another cash-out of the same amount. Finish that one first: this one gets its buyer by itself.',
   no_buyer: 'Nobody is buying for their app right now. Try again in a few minutes.',
   binance_down: 'Binance did not answer. Try again.',
   no_order: 'That cash-out is not there any more.'
};

export type CashMove = 'selling' | 'paid' | 'got' | 'done' | 'problem' | 'locked' | 'cancelled' | 'given_back' | 'refresh' | 'coins_ready' | 'coins_retry';

export const moveCashOut = async (id: string, to: CashMove, extra: { problem?: CashProblem; backTx?: string } = {}): Promise<void> => {
   const got = await call<{ ok?: boolean; why?: string }>({ payAbroad: 'cash_move', id, to, ...extra });
   if (got?.ok !== true) throw new Error(MOVE_WHY[got?.why ?? ''] ?? 'That did not work. Try again.');
};

/** The owner's own test with a few cents (supabase/functions/_shared/payAbroadTryChange.ts), and what came of it in words. */
const TRY_SAYS: Record<string, string> = {
   no_key: 'The Binance key is not linked.',
   no_answer: 'Binance did not answer. Nothing was changed. Try again in a minute.',
   busy: 'A borrower’s money is being changed right now. Try again when it is ready.',
   no_deposit: 'No USDC deposit of $1 or less was found. Send 10 cents of USDC on Base to your Binance, wait a minute, and press again.',
   tried: 'This deposit was tested already. To test again, send a few cents more.',
   slow: 'Binance has not finished yet. Look in Binance before you test again.',
   stuck: 'Binance did not do it.',
   not_owner: 'Only the owner can do this.'
};
export const tryChange = async (): Promise<{ ok: boolean; text: string }> => {
   const got = await call<{ ok?: boolean; usdc?: number; usdt?: number; why?: string; says?: string }>({ payAbroad: 'try_change' });
   if (got?.ok) return { ok: true, text: `It works: $${got.usdc} USDC became ${got.usdt} USDT, and it is in Funding. Telegram has the test post.` };
   const text = TRY_SAYS[got?.why ?? ''] ?? 'No answer came back. Look in Binance before you press again.';
   return { ok: false, text: got?.says ? `${text} ${got.says}` : text };
};
