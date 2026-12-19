// When to warn the team about DeepSeek credit (deepseek-balance-watch, every hour). Pure, no imports.
//
// Any top-up (the balance is clearly higher than at the last check) becomes the new 100% and arms both warnings again.
// Until 2026-12-19 only a balance above the highest one ever seen did that, so after the first warning the watch said
// nothing for three weeks, also when the account reached $0.
//
// One post when a quarter or less is left, one more when it is empty. State: telegram_bot_settings.deepseek_credit_state.

export const DEEPSEEK_CREDIT_KEY = 'deepseek_credit_state';

const LOW_FRACTION = 0.25;
/** More than rounding (the balance has two decimals), less than any real top-up. */
const TOP_UP_MIN = 0.1;
/** It sat at $0.01 for hours before it said $0.00: one cent pays for nothing. */
const EMPTY_AT = 0.01;

export type CreditLevel = 'ok' | 'low' | 'empty';
/** last = balance at the last check, full = balance after the last top-up, told = the strongest warning posted since then. */
export type DeepSeekCreditState = { last: number; full: number; told: CreditLevel };

export const parseDeepSeekCredit = (raw: string | null | undefined): DeepSeekCreditState | null => {
   try {
      const s = JSON.parse(raw ?? '') as DeepSeekCreditState;
      return s && Number.isFinite(s.last) && Number.isFinite(s.full) && ['ok', 'low', 'empty'].includes(s.told) ? s : null;
   } catch {
      return null;
   }
};

const RANK: Record<CreditLevel, number> = { ok: 0, low: 1, empty: 2 };

/**
 * What to post and what to save. `seen` is the state without this warning: save it when nothing was posted, so a post
 * that failed is tried again next hour. `usable` false = DeepSeek itself says the balance is too low for a call.
 */
export const deepSeekCreditStep = (
   before: DeepSeekCreditState | null,
   balance: number,
   usable = true
): { level: CreditLevel; warn: 'low' | 'empty' | null; seen: DeepSeekCreditState; next: DeepSeekCreditState } => {
   const toppedUp = !before || balance - before.last >= TOP_UP_MIN - 1e-9;
   const seen: DeepSeekCreditState = toppedUp ? { last: balance, full: balance, told: 'ok' } : { ...before, last: balance };
   const level: CreditLevel = !usable || balance <= EMPTY_AT ? 'empty' : balance <= seen.full * LOW_FRACTION ? 'low' : 'ok';
   const warn = level !== 'ok' && RANK[level] > RANK[seen.told] ? level : null;
   return { level, warn, seen, next: warn ? { ...seen, told: warn } : seen };
};

const money = (n: number, currency: string) => (currency === 'USD' ? `$${n.toFixed(2)}` : `${n.toFixed(2)} ${currency}`);

/** Plain text: sendTelegramMessage has no HTML mode. */
export const deepSeekCreditText = (warn: 'low' | 'empty', balance: number, full: number, currency = 'USD'): string =>
   (warn === 'empty'
      ? [
           `🚨 DeepSeek credit has run out (${money(balance, currency)} left).`,
           'The AI can’t read income papers or answer support chat until we top up. Please do it now.'
        ]
      : [
           `🔋 DeepSeek credit is low: ${money(balance, currency)} left of ${money(full, currency)}.`,
           'When it runs out, the AI can’t read income papers or answer support chat.'
        ]
   )
      .concat('', 'Top up: https://platform.deepseek.com/top_up')
      .join('\n');
