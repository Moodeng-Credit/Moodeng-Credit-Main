// The team card's link to the admin "Income check" page for one pre-screening with the income questions
// (/admin/income-checks/:id, src/app/admin/incomeCheck/). A URL button only: no Telegram callback.
import type { TelegramInlineKeyboard } from './telegram.ts';

export const INCOME_CHECK_URL = 'https://moodeng.app/admin/income-checks';

/** One keyboard row: "💰 Income check" → the page for this pre-screening (only the row id in the URL). */
export const incomeCheckRow = (id: string): TelegramInlineKeyboard[number] => [
   { text: '💰 Income check', url: `${INCOME_CHECK_URL}/${id}` }
];
