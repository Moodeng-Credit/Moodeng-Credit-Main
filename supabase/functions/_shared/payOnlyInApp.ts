// "Pay only in your own account" (owner's rule, 2026-12-25): repayments go through the app, never through a person. Every
// borrower reads this at sign-up, when the loan is funded and in every reminder. No imports: the app uses these words
// too (src/components/PayOnlyInApp.tsx).
//
// Not on it: the WhatsApp templates and Messenger's outside-24-hours reminder. Meta approved those words as they are.

const FULL: Record<string, string> = {
   en: 'Pay only in your own account at moodeng.app. Never pay a person, even the one who invited you. They don’t work for Moodeng.',
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: 'Magbayad lang sa sarili mong account sa moodeng.app. Huwag magbayad sa kahit sinong tao, kahit sa nag-invite sa’yo. Hindi sila taga-Moodeng.',
   // Indonesia also pays from the bot (Walt), so the bot is named.
   id: 'Bayar hanya di akunmu sendiri di moodeng.app atau di bot Telegram Moodeng. Jangan pernah bayar ke orang, walau dia yang mengundangmu. Dia bukan dari Moodeng.',
   th: 'จ่ายเฉพาะในบัญชีของคุณเองที่ moodeng.app เท่านั้น อย่าจ่ายให้คนอื่นเด็ดขาด แม้เป็นคนที่ชวนคุณมา เขาไม่ได้ทำงานให้ Moodeng',
   vi: 'Chỉ trả tiền trong tài khoản của chính bạn tại moodeng.app. Đừng bao giờ trả cho một người nào, kể cả người đã mời bạn. Họ không làm việc cho Moodeng.'
};

/** For a phone's lock screen and the Home pay card. */
const SHORT: Record<string, string> = {
   en: 'Pay only in moodeng.app. Never pay a person.',
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: 'Sa moodeng.app lang magbayad. Huwag sa tao.',
   id: 'Bayar hanya di Moodeng. Jangan ke orang.',
   th: 'จ่ายใน moodeng.app เท่านั้น อย่าจ่ายให้คน',
   vi: 'Chỉ trả tại moodeng.app. Đừng trả cho người nào.'
};

/**
 * On Repay while they pay in their own money (2027-01-02): there they DO send it to a person, the money changer the page
 * names. "Never pay a person" would stop an honest payment, so it says which person: the one on this page, never one from a
 * chat.
 */
const CASH: Record<string, string> = {
   en: 'Send money only to the name and number on this page. Never to one from a chat, even from the person who invited you.',
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: 'Magpadala lang ng pera sa pangalan at numerong nasa page na ito. Huwag sa galing sa chat, kahit sa nag-invite sa’yo.'
};
export const payOnlyCash = (locale?: string | null): string => CASH[locale ?? 'en'] ?? CASH.en;

/** The whole warning, no sign in front (screens draw their own). An unknown language = English. Pure. */
export const payOnlyInApp = (locale?: string | null): string => FULL[locale ?? 'en'] ?? FULL.en;

export const payOnlyInAppShort = (locale?: string | null): string => SHORT[locale ?? 'en'] ?? SHORT.en;

/** As its own line in a message: "⚠️ Pay only in your own account…". Pure. */
export const payOnlyLine = (locale?: string | null): string => `⚠️ ${payOnlyInApp(locale)}`;
