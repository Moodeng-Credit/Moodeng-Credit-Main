// "Help Moodeng say yes" (evidence spec phase 4, switch evidence_dashboard): the cards an approved borrower sees on
// the dashboard. Each card names ONE exact thing to send, says what it does for them, and takes them to the place
// that already takes it. At most two open cards, most useful first. A finished card becomes a quiet "Got it" row;
// when every card that applies is done, a checked list in plain words.
//
// Owner decision 2026-12-07: NO meter, mood, "{n} of {m}" count, dots or progress bar. Nothing here measures them.
//
// Pure: no I/O, no clock (the month comes from the server, or `today` is passed in), no browser. The facts come from
// public.evidence_dashboard_cards() (migration 20261207170000), which returns only what is on file, never a score,
// flag or verdict. "On file" is not "it fits": a history the team marked 'off' is not missing, so it is never asked
// for again here (the claims model's completeness() counts 'off' as missing; this file does not use it).
//
// The card list is DATA (HELP_CARDS): business photo cards and the screen-recording card (later PRs) are new rows.
// A row either links to the EXISTING place that takes that thing (`to`), or opens the dashboard's own small send sheet
// (`send`: the electric bill and the GScore, which only the sign-up questions took before; the sheet is
// src/views/dashboard-v2/components/HelpSendSheet.tsx, the server read _shared/evidenceCardRead.ts).

export type HelpLanguage = 'en' | 'fil';
/** The languages the page translation words from the English: only the card titles and "Got it" have their own here. */
export type HelpLocale = HelpLanguage | 'id' | 'th' | 'vi';
export type HelpText = { en: string; fil: string };
const t = (en: string, fil: string): HelpText => ({ en, fil });

export type PayLands = 'gcash' | 'maya' | 'bank' | 'cash';
export type HistoryApp = 'gcash' | 'maya' | 'bank';
export type PayslipMonth = 'none' | 'half' | 'full';

export const HELP_CARD_IDS = ['history', 'pay_paper', 'other_half', 'bill', 'gscore'] as const;
export type HelpCardId = (typeof HELP_CARD_IDS)[number];
/** The cards sent through the dashboard's own send sheet. */
export type HelpSendCard = 'bill' | 'gscore';

/** What public.evidence_dashboard_cards() answers, parsed. `on: false` = show nothing. */
export type HelpFacts = {
   on: boolean;
   /** 'YYYY-MM': the last full month in Asia/Manila. */
   month: string | null;
   payLands: PayLands | null;
   sentApp: HistoryApp | null;
   history: boolean;
   payslip: PayslipMonth;
   /** A paper that SAYS the pay is on file (payslip, COE, contract, platform earnings, permit): not money landing. */
   payPaper: boolean;
   bill: boolean;
   gscore: boolean;
   /** They chose "Show it to us in your call" for the GScore on the dashboard: that card hides (it is not done). */
   gscoreCall: boolean;
   job: boolean;
   jobStart: boolean;
   pay: boolean;
   hidden: HelpCardId[];
};

export const HELP_FACTS_OFF: HelpFacts = Object.freeze({
   on: false,
   month: null,
   payLands: null,
   sentApp: null,
   history: false,
   payslip: 'none',
   payPaper: false,
   bill: false,
   gscore: false,
   gscoreCall: false,
   job: false,
   jobStart: false,
   pay: false,
   hidden: []
}) as HelpFacts;

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null =>
   typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null;

/** The server's answer → facts. Anything unexpected = off (nothing shown). */
export function parseHelpFacts(raw: unknown): HelpFacts {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return HELP_FACTS_OFF;
   const r = raw as Record<string, unknown>;
   if (r.on !== true) return HELP_FACTS_OFF;
   return {
      on: true,
      month: typeof r.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month) ? r.month : null,
      payLands: oneOf(['gcash', 'maya', 'bank', 'cash'] as const, r.pay_lands),
      sentApp: oneOf(['gcash', 'maya', 'bank'] as const, r.sent_app),
      history: r.history === true,
      payslip: oneOf(['none', 'half', 'full'] as const, r.payslip) ?? 'none',
      payPaper: r.pay_paper === true,
      bill: r.bill === true,
      gscore: r.gscore === true,
      gscoreCall: r.gscore_call === true,
      job: r.job === true,
      jobStart: r.job_start === true,
      pay: r.pay === true,
      hidden: Array.isArray(r.hidden) ? r.hidden.map((x) => oneOf(HELP_CARD_IDS, x)).filter((x): x is HelpCardId => x !== null) : []
   };
}

// ── words ──────────────────────────────────────────────────────────────────────────────────────────────
const MONTHS: Record<HelpLanguage, string[]> = {
   en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
   // FIL: native check
   fil: ['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre']
};

/** 'YYYY-MM' of the month before `today`'s month in Asia/Manila (UTC+8, no daylight saving). */
export function lastFullMonthManila(today: Date): string {
   const manila = new Date(today.getTime() + 8 * 3_600_000);
   const y = manila.getUTCFullYear();
   const m = manila.getUTCMonth(); // 0-11, this month
   return m === 0 ? `${y - 1}-12` : `${y}-${String(m).padStart(2, '0')}`;
}

export const monthName = (month: string, lang: HelpLanguage): string => MONTHS[lang][Number(month.slice(5, 7)) - 1] ?? '';

/** The app named on the history card: where their pay lands, else what they already sent, else GCash. */
export function historyApp(f: Pick<HelpFacts, 'payLands' | 'sentApp'>): HistoryApp {
   if (f.payLands && f.payLands !== 'cash') return f.payLands;
   return f.sentApp ?? 'gcash';
}

// FIL: native check (these names stay in English in Filipino too, as on the sign-up cards)
const APP_HISTORY: Record<HistoryApp, HelpText> = {
   gcash: t('GCash history', 'GCash history'),
   maya: t('Maya history', 'Maya history'),
   bank: t('bank statement', 'bank statement')
};

const LOCK_LINE = t(
   'We never post it or show it to anyone outside our team.',
   'Hindi namin ito ipo-post o ipapakita sa kahit sino sa labas ng team namin.' // FIL: native check
);

export const HELP_COPY = {
   section: t(
      'Help Moodeng say yes',
      'Tulungan si Moodeng na mag-yes' // FIL: native check
   ),
   lock: LOCK_LINE,
   why: t('Why?', 'Bakit?'), // FIL: native check
   notNow: t(
      'Not now',
      'Hindi muna' // FIL: native check (the app's own word for "Not now")
   ),
   close: t(
      'Close',
      'Isara' // FIL: native check
   ),
   gotIt: t(
      'Got it',
      'Natanggap na' // FIL: native check
   ),
   allDone: t(
      'All set. Thank you!',
      'Kumpleto na. Salamat!' // FIL: native check
   ),
   sheetTitle: t(
      'Why we ask',
      'Bakit namin hinihingi' // FIL: native check
   )
} as const;

// ── the cards (data) ───────────────────────────────────────────────────────────────────────────────────
export type HelpCardContext = { facts: HelpFacts; month: string; lang: HelpLanguage };

export type HelpCardRow = {
   id: HelpCardId;
   /** A fixed friendly picture (never a mood). */
   hippo: string;
   /** Does this card apply to them at all? */
   applies: (f: HelpFacts) => boolean;
   /** Is the thing on file? */
   done: (f: HelpFacts) => boolean;
   /**
    * Where the button goes: the EXISTING place that takes this thing (the Documents page, opened straight on that
    * document with ?send=). null = no place an approved borrower can reach today, so the card is never shown (kept
    * here, tested, for when that place exists).
    */
   to: ((c: HelpCardContext) => string) | null;
   /** Instead of a link: the button opens the dashboard's send sheet for this card. */
   send?: HelpSendCard;
   title: (c: HelpCardContext) => string;
   why: HelpText;
   button: (c: HelpCardContext) => string;
   /** The "Why?" sheet: 3 lines at most (what we look at · what we don't do with it · they can skip it for now). */
   sheet: [HelpText, HelpText, HelpText];
   /** The "Got it" row / checked-list words. */
   doneLabel: (c: HelpCardContext) => string;
};

const SKIP_LINE = t(
   'Not ready? Tap Not now. It can wait.',
   'Hindi pa handa? I-tap ang Hindi muna. Puwedeng hintayin.' // FIL: native check
);

const pick = (x: HelpText, lang: HelpLanguage) => x[lang];

export const HELP_CARDS: readonly HelpCardRow[] = [
   {
      id: 'history',
      hippo: '/intake-interview/h-phone.webp',
      applies: () => true,
      done: (f) => f.history,
      to: ({ facts }) => `/documents?again=1&send=${historyApp(facts) === 'bank' ? 'bank_statement' : 'wallet_history'}`,
      title: ({ facts, month, lang }) => {
         const app = pick(APP_HISTORY[historyApp(facts)], lang);
         const m = monthName(month, lang);
         return lang === 'fil'
            ? `I-send ang **${app}** mo para sa **${m}**` // FIL: native check
            : `Send your **${app}** for **${m}**`;
      },
      why: t(
         'A full month of history helps Moodeng raise your limit sooner.',
         'Mas mabilis matutulungan ni Moodeng na tumaas ang limit mo kapag may isang buong buwan ng history.' // FIL: native check
      ),
      button: ({ facts, lang }) => {
         const app = pick(APP_HISTORY[historyApp(facts)], lang);
         return lang === 'fil' ? `I-send ang ${app}` : `Send ${app}`; // FIL: native check
      },
      sheet: [
         t(
            'We look at the money coming in each month.',
            'Tinitingnan namin ang perang pumapasok bawat buwan.' // FIL: native check
         ),
         t(
            'We can’t open your account or move your money.',
            'Hindi namin mabubuksan ang account mo o magagalaw ang pera mo.' // FIL: native check
         ),
         SKIP_LINE
      ],
      doneLabel: ({ lang }) => (lang === 'fil' ? 'Isang buwan ng history' : 'A month of history') // FIL: native check
   },
   {
      // History alone shows money LANDING; this asks for the paper that SAYS the pay (team request 2026-12-14: a
      // borrower with only a bank statement on file was never asked for one). Once any payslip is on file,
      // other_half takes over for the month.
      // The title and button name the payslip (one exact action). The line under it says a COE or client contract
      // works too: since 2026-12-14 one sent alone on the Documents page is kept as a pay paper (incomeDocPapers.ts).
      id: 'pay_paper',
      hippo: '/intake-interview/h-paper.webp',
      applies: (f) => f.payslip === 'none',
      done: (f) => f.payPaper,
      to: () => '/documents?again=1&send=payslip',
      title: ({ lang }) => (lang === 'fil' ? 'I-send ang **payslip** mo' : 'Send your **payslip**'), // FIL: native check
      why: t(
         'A payslip shows what your job pays. No payslip? A COE or client contract works too.',
         'Makikita sa payslip ang sahod mo sa trabaho. Walang payslip? Puwede rin ang COE o client contract.' // FIL: native check
      ),
      button: ({ lang }) => (lang === 'fil' ? 'I-send ang payslip' : 'Send payslip'), // FIL: native check
      sheet: [
         t(
            'We look at your name, your employer or client, and your pay.',
            'Tinitingnan namin ang pangalan mo, ang employer o client mo, at ang sahod mo.' // FIL: native check
         ),
         LOCK_LINE,
         SKIP_LINE
      ],
      doneLabel: ({ lang }) => (lang === 'fil' ? 'Papel na nagpapakita ng sahod mo' : 'A paper that shows your pay') // FIL: native check
   },
   {
      id: 'other_half',
      hippo: '/intake-interview/h-calendar.webp',
      applies: (f) => f.payslip !== 'none',
      done: (f) => f.payslip === 'full',
      to: () => '/documents?again=1&send=payslip',
      title: ({ month, lang }) =>
         lang === 'fil'
            ? `I-send ang kabilang kalahati ng **${monthName(month, lang)}**` // FIL: native check
            : `Send the other half of **${monthName(month, lang)}**`,
      why: t(
         'Both payslips show your whole month of pay.',
         'Makikita sa dalawang payslip ang buong buwan ng sahod mo.' // FIL: native check
      ),
      button: ({ lang }) => (lang === 'fil' ? 'Magdagdag ng payslip' : 'Add payslip'), // FIL: native check
      sheet: [
         t(
            'We look at your pay and the dates it covers.',
            'Tinitingnan namin ang sahod mo at ang mga petsang sakop nito.' // FIL: native check
         ),
         LOCK_LINE,
         SKIP_LINE
      ],
      doneLabel: ({ month, lang }) => (lang === 'fil' ? `Sahod mo sa ${monthName(month, lang)}` : `Your pay for ${monthName(month, lang)}`) // FIL: native check
   },
   {
      id: 'bill',
      hippo: '/intake-interview/h-paper.webp',
      applies: () => true,
      done: (f) => f.bill,
      // The Documents page would read a bill as "not proof of income", so the dashboard's own send sheet takes it
      // (check-loan-input evidence_card_read: the sign-up bill reader).
      to: null,
      send: 'bill',
      title: ({ lang }) => (lang === 'fil' ? 'Kunan ng photo ang **electric bill** mo' : 'Take a photo of your **electric bill**'), // FIL: native check
      why: t(
         'A bill shows where you live and what you pay each month.',
         'Makikita sa bill kung saan ka nakatira at magkano ang binabayaran mo bawat buwan.' // FIL: native check
      ),
      button: ({ lang }) => (lang === 'fil' ? 'Kumuha ng photo' : 'Take photo'), // FIL: native check
      sheet: [
         t(
            'We look at the name on it, the amount and the due date.',
            'Tinitingnan namin ang pangalan, halaga at due date.' // FIL: native check
         ),
         t(
            'A photo can’t open your account or pay anything.',
            'Hindi mabubuksan ng photo ang account mo o makakabayad ng kahit ano.' // FIL: native check
         ),
         SKIP_LINE
      ],
      doneLabel: ({ lang }) => (lang === 'fil' ? 'Isang bill' : 'One bill') // FIL: native check
   },
   {
      id: 'gscore',
      hippo: '/intake-interview/h-phone.webp',
      // GCash users only: their pay lands in GCash, or the history they sent is GCash. When they chose "Show it to us in
      // your call" on the dashboard the card is put away (like "Not now", for good): not done, so never "All set".
      applies: (f) => f.payLands === 'gcash' || (f.payLands == null && f.sentApp === 'gcash'),
      done: (f) => f.gscore,
      // The dashboard's own send sheet (check-loan-input evidence_card_read: the sign-up GScore reader).
      to: null,
      send: 'gscore',
      title: ({ lang }) => (lang === 'fil' ? 'Mag-screenshot ng **GScore** mo' : 'Take a screenshot of your **GScore**'), // FIL: native check
      why: t(
         'Your GScore shows how you use GCash over time.',
         'Makikita sa GScore mo kung paano mo ginagamit ang GCash sa paglipas ng panahon.' // FIL: native check
      ),
      button: ({ lang }) => (lang === 'fil' ? 'I-send ang screenshot' : 'Send screenshot'), // FIL: native check
      sheet: [
         t(
            'We look at the GScore page only.',
            'Ang GScore page lang ang tinitingnan namin.' // FIL: native check
         ),
         t(
            'We can’t open your GCash or move your money.',
            'Hindi namin mabubuksan ang GCash mo o magagalaw ang pera mo.' // FIL: native check
         ),
         SKIP_LINE
      ],
      doneLabel: ({ lang }) => (lang === 'fil' ? 'GScore mo' : 'Your GScore') // FIL: native check
   }
];

// ── the titles in the other languages ──────────────────────────────────────────────────────────────────
// A title has bold words inside it, so the page translation would see it in pieces and in the English word order.
type OtherLocale = Exclude<HelpLocale, HelpLanguage>;
const OTHER_MONTHS: Record<OtherLocale, (m: number) => string> = {
   id: (m) =>
      ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][m - 1],
   th: (m) =>
      [
         'มกราคม',
         'กุมภาพันธ์',
         'มีนาคม',
         'เมษายน',
         'พฤษภาคม',
         'มิถุนายน',
         'กรกฎาคม',
         'สิงหาคม',
         'กันยายน',
         'ตุลาคม',
         'พฤศจิกายน',
         'ธันวาคม'
      ][m - 1],
   // In words, as on the papers screens ("Lương tháng Mười Một của bạn").
   vi: (m) => `tháng ${['Một', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười Một', 'Mười Hai'][m - 1]}`
};
const OTHER_HISTORY: Record<OtherLocale, Record<HistoryApp, string>> = {
   id: { gcash: 'riwayat GCash', maya: 'riwayat Maya', bank: 'rekening koran' },
   th: { gcash: 'ประวัติ GCash', maya: 'ประวัติ Maya', bank: 'รายการเดินบัญชี' },
   vi: { gcash: 'lịch sử GCash', maya: 'lịch sử Maya', bank: 'sao kê ngân hàng' }
};
const OTHER_TITLES: Record<OtherLocale, Record<HelpCardId, (history: string, month: string) => string>> = {
   id: {
      history: (h, m) => `Kirim **${h}** bulan **${m}**`,
      pay_paper: () => 'Kirim **slip gaji** kamu',
      other_half: (_h, m) => `Kirim setengah lainnya untuk **${m}**`,
      bill: () => 'Foto **tagihan listrik** kamu',
      gscore: () => 'Ambil screenshot **GScore** kamu'
   },
   th: {
      history: (h, m) => `ส่ง**${h}** ของเดือน**${m}**`,
      pay_paper: () => 'ส่ง**สลิปเงินเดือน**ของคุณ',
      other_half: (_h, m) => `ส่งอีกครึ่งหนึ่งของเดือน**${m}**`,
      bill: () => 'ถ่ายรูป**บิลค่าไฟ**ของคุณ',
      gscore: () => 'ถ่ายภาพหน้าจอ **GScore** ของคุณ'
   },
   vi: {
      history: (h, m) => `Gửi **${h}** của **${m}**`,
      pay_paper: () => 'Gửi **phiếu lương** của bạn',
      other_half: (_h, m) => `Gửi nửa còn lại của **${m}**`,
      bill: () => 'Chụp ảnh **hóa đơn tiền điện** của bạn',
      gscore: () => 'Chụp màn hình **GScore** của bạn'
   }
};

/** The card's title in the app's language (English and Filipino: the row's own words). */
const titleIn = (row: HelpCardRow, c: HelpCardContext, locale: HelpLocale): string =>
   locale === 'en' || locale === 'fil'
      ? row.title(c)
      : OTHER_TITLES[locale][row.id](OTHER_HISTORY[locale][historyApp(c.facts)], OTHER_MONTHS[locale](Number(c.month.slice(5, 7))));

/** "Got it" on a finished card's row = we received it. The page translation's own "Got it" is the button "I understand". */
const GOT_IT: Record<HelpLocale, string> = { ...HELP_COPY.gotIt, id: 'Sudah diterima', th: 'ได้รับแล้ว', vi: 'Đã nhận' };
export const gotItIn = (locale: HelpLocale): string => GOT_IT[locale];

// ── the plain-words list when everything is done ───────────────────────────────────────────────────────
export const CHECKLIST: readonly { id: string; has: (f: HelpFacts) => boolean; label: HelpText }[] = [
   { id: 'job', has: (f) => f.job, label: t('Your job', 'Ang trabaho mo') }, // FIL: native check
   { id: 'job_start', has: (f) => f.jobStart, label: t('When you started', 'Kailan ka nagsimula') }, // FIL: native check
   { id: 'pay', has: (f) => f.pay, label: t('Your pay', 'Ang sahod mo') }, // FIL: native check
   { id: 'pay_lands', has: (f) => f.payLands != null, label: t('Where it lands', 'Saan ito pumapasok') }, // FIL: native check
   { id: 'bill', has: (f) => f.bill, label: t('One bill', 'Isang bill') }, // FIL: native check
   { id: 'history', has: (f) => f.history, label: t('A month of history', 'Isang buwan ng history') } // FIL: native check
];

// ── what to show ───────────────────────────────────────────────────────────────────────────────────────
export const MAX_OPEN_CARDS = 2;

export type OpenHelpCard = {
   id: HelpCardId;
   hippo: string;
   title: string;
   why: string;
   button: string;
   /** Where the button goes (a link card), or null for a send-sheet card. */
   to: string | null;
   /** The send sheet this card's button opens, or null for a link card. */
   send: HelpSendCard | null;
   sheet: string[];
};
export type DoneHelpRow = { id: HelpCardId; label: string };

export type HelpView =
   | { kind: 'none' }
   | { kind: 'cards'; open: OpenHelpCard[]; done: DoneHelpRow[] }
   | { kind: 'all_done'; checklist: { id: string; label: string }[] };

export type HelpCardsInput = {
   facts: HelpFacts;
   lang: HelpLanguage;
   /** The app's language, for the titles; absent = `lang`. */
   locale?: HelpLocale;
   /** Used only when the server sent no month. */
   today: Date;
   /** Cards they just tapped "Not now" on (before the server's answer comes back). */
   hiddenNow?: readonly HelpCardId[];
   /** Cards just sent and read from the send sheet (before the server's answer comes back): "Got it" at once. */
   doneNow?: readonly HelpCardId[];
   /** The card table; tests pass their own rows. */
   rows?: readonly HelpCardRow[];
};

/**
 * What the section shows. Pure and deterministic.
 * - cards: at most MAX_OPEN_CARDS open cards (in table order: most useful first) + "Got it" rows for cards that
 *   apply and are done.
 * - all_done: every card that applies and can be sent is done (and none is waiting behind "Not now"); the checked
 *   list shows only the rows on file for them.
 * - none: nothing open (everything left is behind "Not now" or has no place to send it), or nothing to list.
 */
export function openHelpCards(input: HelpCardsInput): HelpView {
   const { facts, lang } = input;
   if (!facts.on) return { kind: 'none' };
   const rows = input.rows ?? HELP_CARDS;
   const month = facts.month ?? lastFullMonthManila(input.today);
   const ctx: HelpCardContext = { facts, month, lang };
   const hidden = new Set<HelpCardId>([
      ...facts.hidden,
      ...(input.hiddenNow ?? []),
      ...(facts.gscoreCall && !facts.gscore ? (['gscore'] as const) : [])
   ]);
   const doneNow = new Set<HelpCardId>(input.doneNow ?? []);
   const isDone = (r: HelpCardRow) => doneNow.has(r.id) || r.done(facts);

   const applying = rows.filter((r) => r.applies(facts));
   const sendable = applying.filter((r) => r.to !== null || r.send != null);
   const waiting = sendable.filter((r) => !isDone(r));
   const open = waiting
      .filter((r) => !hidden.has(r.id))
      .slice(0, MAX_OPEN_CARDS)
      .map(
         (r): OpenHelpCard => ({
            id: r.id,
            hippo: r.hippo,
            title: titleIn(r, ctx, input.locale ?? lang),
            why: r.why[lang],
            button: r.button(ctx),
            to: r.to ? r.to(ctx) : null,
            send: r.to ? null : (r.send ?? null),
            sheet: r.sheet.slice(0, 3).map((line) => line[lang])
         })
      );
   const done = applying.filter(isDone).map((r): DoneHelpRow => ({ id: r.id, label: r.doneLabel(ctx) }));

   if (open.length) return { kind: 'cards', open, done };
   if (waiting.length) return { kind: 'none' }; // the rest is behind "Not now"
   const onFile: HelpFacts = { ...facts, bill: facts.bill || doneNow.has('bill'), gscore: facts.gscore || doneNow.has('gscore') };
   const checklist = CHECKLIST.filter((c) => c.has(onFile)).map((c) => ({ id: c.id, label: c.label[lang] }));
   return checklist.length && done.length ? { kind: 'all_done', checklist } : { kind: 'none' };
}
