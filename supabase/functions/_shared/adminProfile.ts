// 👤 Open profile (George 2026-12-06): every card the team gets in the Telegram Pre Screening group has a button that
// opens that borrower's admin page, /admin/user/<id>. Same base as the other /admin/user/ links the team gets
// (duplicateAccount.ts, payoutWatch.ts, preScreenDaily.ts). Pure, no env reads: the keyboards stay testable.
//
// It goes on the card's own keyboard: beside a lone short link button (👀 Open this document, ▶️ Watch the
// answers) when there is one, otherwise on its own row. Places that later edit a card keep its link buttons with
// adminCards.linkRows, so the button stays; places that rebuild a keyboard from scratch pass the user id again.
import type { TelegramButton, TelegramInlineKeyboard } from './telegram.ts';

export const ADMIN_PROFILE_BASE = 'https://moodeng.app/admin/user/';
export const OPEN_PROFILE_TEXT = '👤 Open profile';

export const adminProfileUrl = (userId: string) => `${ADMIN_PROFILE_BASE}${userId}`;
export const openProfileButton = (userId: string): TelegramButton => ({ text: OPEN_PROFILE_TEXT, url: adminProfileUrl(userId) });

// A link button whose label is this short still reads in full with 👤 Open profile beside it on a phone.
const FITS_BESIDE = 24;

/**
 * The keyboard with 👤 Open profile added once. No user id (a pre-screening before sign-up) → unchanged. Pure.
 */
export const withProfileButton = (keyboard: TelegramInlineKeyboard, userId: string | null | undefined): TelegramInlineKeyboard => {
   if (!userId || keyboard.some((row) => row.some((b) => b.text === OPEN_PROFILE_TEXT))) return keyboard;
   const i = keyboard.findIndex((row) => row.length === 1 && 'url' in row[0] && row[0].text.length <= FITS_BESIDE);
   if (i === -1) return [...keyboard, [openProfileButton(userId)]];
   return keyboard.map((row, j) => (j === i ? [...row, openProfileButton(userId)] : row));
};
