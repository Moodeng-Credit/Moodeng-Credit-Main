// The Messenger reply to photos we were waiting for as proof of income but that are not proof: what they are,
// and the one thing to send instead (George, 2026-12-13: a seller sent ten GCash "Express Send" receipts, was
// told twice "we're checking", then got only "Thanks for sending it!" — "there's literally no system for
// giving feedback to the user from the AI"). The app's statement step already says this on its card
// (src/lib/statement/strings.ts dk_*); this is the same answer in the chat. Pure.
import { type DocKind, docKindOf } from './docKind.ts';

type Lang = 'en' | 'fil' | 'id';

// A Moodeng screen, an error, a loan app, a chat: the reader's reason often has "balance" or "screen" in it,
// which would read as a wallet home screen. These are just "not proof".
const NOT_A_WALLET = /moodeng|error|loading|went wrong|loan app|lending|\bchat\b|conversation|crypto|usdc/;

/** What the photo is, from the reader's reason for refusing it. Pure. */
export const photoKindOf = (reason: string | null | undefined): DocKind =>
   NOT_A_WALLET.test(String(reason ?? '').toLowerCase()) ? 'other' : docKindOf('other', reason);

/**
 * Say what it is and what to send? Not for a Moodeng screen, an error, a chat or a selfie: those are usually a
 * question or a hello, the team gets the ticket, and they keep the plain thank-you (2026-11-27). Pure.
 */
export const tellsWhy = (reason: string | null | undefined): boolean => {
   const r = String(reason ?? '').toLowerCase();
   return !NOT_A_WALLET.test(r) && !/selfie|photo of (a |the )?(person|man|woman|face)|portrait/.test(r);
};

/** The wallet to name in the steps: the one in the photo when the reader saw it, else the market's usual ones. Pure. */
export const walletOf = (lang: Lang, institution: string | null | undefined, market?: string | null): string => {
   const i = String(institution ?? '').toLowerCase();
   for (const app of ['GCash', 'Maya', 'DANA', 'OVO', 'GoPay']) if (i.includes(app.toLowerCase())) return app;
   if (lang === 'id') return 'e-wallet atau bank kamu';
   if (lang === 'fil') return 'GCash o Maya';
   // English outside the Philippines (an Indonesian or Thai borrower with the app in English): no wallet names.
   return !market || market === 'PH' ? 'GCash or Maya' : 'your e-wallet or bank app';
};

const WHAT: Record<Lang, Record<DocKind, (many: boolean, app: string) => string>> = {
   en: {
      receipt: (many) => (many ? 'These are single receipts: one payment each.' : 'This is one receipt: just one payment.'),
      home: (_m, app) => `This is the ${app} home screen.`,
      qr: () => 'This is a QR code.',
      id: () => 'This is an ID or a photo of a person.',
      bill: () => 'This is a bill.',
      payslip: (many) => (many ? 'These are not proof of income.' : 'This is not proof of income.'),
      other: (many) => (many ? 'These are not proof of income.' : 'This is not proof of income.')
   },
   // FIL: native check
   fil: {
      receipt: (many) => (many ? 'Mga single na resibo ito: tig-isang bayad lang.' : 'Isang resibo lang ito: isang bayad lang.'),
      home: (_m, app) => `Home screen ito ng ${app}.`,
      qr: () => 'QR code ito.',
      id: () => 'ID o picture ng tao ito.',
      bill: () => 'Bill ito.',
      payslip: () => 'Hindi ito proof of income.',
      other: () => 'Hindi ito proof of income.'
   },
   // ID: native check
   id: {
      receipt: (many) => (many ? 'Ini bukti transfer satuan: masing-masing satu pembayaran.' : 'Ini satu bukti transfer: hanya satu pembayaran.'),
      home: (_m, app) => `Ini halaman utama ${app}.`,
      qr: () => 'Ini kode QR.',
      id: () => 'Ini KTP atau foto orang.',
      bill: () => 'Ini tagihan.',
      payslip: () => 'Ini bukan bukti penghasilan.',
      other: () => 'Ini bukan bukti penghasilan.'
   }
};

// The default "one thing to send": the wallet's transaction list for the last 30 days.
const SEND: Record<Lang, (app: string) => string> = {
   en: (app) => `open ${app} → Transactions → screenshot every page for the last 30 days. Send the screenshots here.`,
   // FIL: native check
   fil: (app) => `buksan ang ${app} → Transactions → i-screenshot ang bawat page ng huling 30 araw. I-send ang mga screenshot dito.`,
   // ID: native check
   id: (app) => `buka ${app} → Riwayat transaksi → screenshot semua halaman 30 hari terakhir. Kirim screenshot-nya di sini.`
};

// The same without "send them here": their website link follows on its own line (sendLink.ts).
const TAKE: Record<Lang, (app: string) => string> = {
   en: (app) => `open ${app} → Transactions → screenshot every page for the last 30 days.`,
   // FIL: native check
   fil: (app) => `buksan ang ${app} → Transactions → i-screenshot ang bawat page ng huling 30 araw.`,
   // ID: native check
   id: (app) => `buka ${app} → Riwayat transaksi → screenshot semua halaman 30 hari terakhir.`
};
const ADD_HERE: Record<Lang, (url: string) => string> = {
   en: (url) => `Add it here, not in this chat:\n${url}`,
   // FIL: native check
   fil: (url) => `Dito mo i-add, hindi sa chat:\n${url}`,
   // ID: native check
   id: (url) => `Tambahkan di sini, bukan di chat:\n${url}`
};

const TEXT: Record<Lang, (o: { files: number; what: string; send: string }) => string> = {
   en: ({ files, what, send }) =>
      `We checked your ${files === 1 ? 'photo' : `${files} photos`} 🦛 ${what} We can’t see your income from ${files === 1 ? 'it' : 'them'}.\n\nPlease send this instead 👉 ${send}`,
   // FIL: native check
   fil: ({ files, what, send }) =>
      `Na-check namin ang ${files === 1 ? 'photo' : `${files} photos`} mo 🦛 ${what} Hindi namin makita ang income mo dito.\n\nIto ang ipadala mo 👉 ${send}`,
   // ID: native check
   id: ({ files, what, send }) => `Sudah kami cek ${files === 1 ? 'fotomu' : `${files} fotomu`} 🦛 ${what} Penghasilanmu tidak terlihat di sini.\n\nKirim ini 👉 ${send}`
};

/**
 * The whole reply: what we saw, then the one thing to send. `lesson`: a live wording lesson for exactly this kind
 * of photo (uploadLessons.ts, already checked there) replaces both lines; the frame around them never changes.
 * `url`: their website link, where it goes (none = in the chat, as before). Pure.
 */
export const photoWhyReply = (
   lang: Lang,
   o: { kind: DocKind; files: number; institution?: string | null; market?: string | null; lesson?: { what: Record<Lang, string>; send: Record<Lang, string> } | null; url?: string | null }
): string => {
   const app = walletOf(lang, o.institution, o.market);
   const files = Math.max(1, o.files);
   const send = o.lesson?.send[lang] ?? (o.url ? TAKE : SEND)[lang](app);
   const text = TEXT[lang]({ files, what: o.lesson?.what[lang] ?? WHAT[lang][o.kind](files > 1, app), send });
   return o.url ? `${text}\n\n${ADD_HERE[lang](o.url)}` : text;
};
