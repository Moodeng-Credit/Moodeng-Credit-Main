import type { LocaleCode } from '@/i18n/translations';

// Invite codes of a scammer we banned (George 2026-12-22): his links and codes show a warning, never a sign-up.
// The database refuses the same codes (app_private.blocked_invite_codes), and vercel.json sends his links to the
// warning page before the app loads, so a shared link's preview is the warning too. Add a code in all three places.
const BLOCKED_CODES = ['MMYMTN27537', 'FHSUWU03816'];

/** The full story (public/scam-warning.html). */
export const SCAM_WARNING_PATH = '/scam-warning';

/** His team code in any spelling around it (MAHJ…, MARCELOMAHJID, "mahjid "), or one of his personal codes. */
export const isBlockedInvite = (raw: string | null | undefined): boolean => {
   const code = (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
   return code.includes('MAHJ') || BLOCKED_CODES.includes(code);
};

/** True for an address that carries his code: /invite/CODE, /screen/CODE, or ?ref= / ?code= / ?invite= on any page. */
export const isBlockedInviteAddress = (address: Pick<Location, 'pathname' | 'search'>): boolean => {
   const inPath = /^\/(?:invite|screen)\/([^/]+)/i.exec(address.pathname)?.[1];
   if (isBlockedInvite(inPath)) return true;
   const query = new URLSearchParams(address.search);
   return ['ref', 'code', 'invite'].some((key) => isBlockedInvite(query.get(key)));
};

/** On page load: his link opens the warning instead of the app. */
export const leaveBlockedInvite = (): void => {
   if (isBlockedInviteAddress(window.location)) window.location.replace(SCAM_WARNING_PATH);
};

/** The short warning where someone types his name or code. Only what borrowers told us and what we hold receipts for. */
export const BLOCKED_INVITE_COPY: Record<LocaleCode, { title: string; body: string; more: string }> = {
   en: {
      title: 'Mahjid is a scammer. We banned him.',
      body: 'Borrowers sent him their loan payments and the money never reached us. We have 4 receipts, ₱5,260 in total. Don’t pay him.',
      more: 'Paid him? Read this'
   },
   fil: {
      title: 'Scammer si Mahjid. Naka-ban na siya.',
      body: 'Nagbayad sa kanya ang ilang borrower at hindi nakarating sa amin ang pera. May 4 na resibo kami, ₱5,260 lahat. Huwag magbayad sa kanya.',
      more: 'Nagbayad ka sa kanya? Basahin ito'
   },
   id: {
      title: 'Mahjid adalah penipu. Dia sudah kami blokir.',
      body: 'Peminjam mengirim pembayaran pinjaman kepadanya dan uangnya tidak pernah sampai ke kami. Kami punya 4 bukti bayar, total ₱5,260. Jangan bayar dia.',
      more: 'Sudah bayar dia? Baca ini'
   },
   th: {
      title: 'Mahjid เป็นมิจฉาชีพ เราแบนเขาแล้ว',
      body: 'ผู้ยืมส่งเงินค่างวดให้เขา แต่เงินไม่เคยมาถึงเรา เรามีใบเสร็จ 4 ใบ รวม ₱5,260 อย่าจ่ายเงินให้เขา',
      more: 'จ่ายให้เขาไปแล้ว? อ่านตรงนี้'
   },
   vi: {
      title: 'Mahjid là kẻ lừa đảo. Chúng tôi đã cấm người này.',
      body: 'Người vay đã gửi tiền trả nợ cho người này và tiền không bao giờ đến chúng tôi. Chúng tôi có 4 biên lai, tổng ₱5,260. Đừng trả tiền cho người này.',
      more: 'Đã trả tiền? Đọc ở đây'
   }
};
