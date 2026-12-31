import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { uploadTwice } from '@/lib/upload/keptUpload';

// What a borrower still has to send, for their own screens: the items on their open proof link and the password of
// a locked PDF (my_info_needed, migration 20261216090000). Shown by InfoNeeded on their request, home and /proof.

export type InfoNeeded = {
   /** Their request that waits off the board for this. */
   amount: number | null;
   token: string | null;
   /** kind 'question' = they type an answer; else a paper or photo to send. */
   items: Array<{ label: string; hint: string | null; kind?: 'question' }>;
   /** triesLeft 0 = no password tries left: ask for screenshots instead. */
   locked: { doc: string; files: string[]; triesLeft: number } | null;
   /** A locked PDF they sent through a proof link; files = what it was asked as ("Your latest payslip"). */
   lockedLink?: LockedLink | null;
   /** Their request waits for a proof of income that is enough for its amount: we read the one they sent and it is not. */
   income?: IncomeAgain | null;
};
/** Why the one they sent does not count (incomeDocGate `missing`), and how many days of history to send. */
export type IncomeAgain = { why: 'none' | 'weak' | 'months' | 'fresh' | 'unread'; days: number };
/** What it is called on their screens. */
export const CLEARER_PROOF = 'A clearer proof of income';
export type LockedLink = { token: string; files: string[]; triesLeft: number };

const strings = (raw: unknown) => (Array.isArray(raw) ? raw : []).filter((f): f is string => typeof f === 'string' && f !== '');

/** One link's locked PDFs (proof_link_locked, or locked_link of my_info_needed). Null = none wait. Pure. */
export function parseLockedLink(raw: unknown, token: string): LockedLink | null {
   if (!raw || typeof raw !== 'object' || !token) return null;
   const r = raw as { files?: unknown; tries_left?: unknown };
   return typeof r.tries_left === 'number' ? { token, files: strings(r.files), triesLeft: r.tries_left } : null;
}

/** The /proof page, signed in or not. checking = we are still looking at what they just sent. Undefined = couldn't be read. */
export async function fetchLockedLink(token: string): Promise<{ locked: LockedLink | null; checking: boolean } | undefined> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('proof_link_locked' as never, { p_token: token } as never);
      if (error) return undefined;
      return { locked: parseLockedLink(data, token), checking: (data as { checking?: unknown } | null)?.checking === true };
   } catch {
      return undefined;
   }
}

const MAX_SHOTS = 10;
const MAX_SHOT_BYTES = 10 * 1024 * 1024;

/** Screenshots of a PDF that won't open, through the same link (add_proof_files). No sign-in. False = not sent. */
export async function sendLinkScreenshots(token: string, shots: File[]): Promise<boolean> {
   const good = shots.filter((f) => /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type) && f.size <= MAX_SHOT_BYTES).slice(0, MAX_SHOTS);
   if (!good.length || good.length < Math.min(shots.length, MAX_SHOTS)) return false;
   try {
      const supabase = getSupabaseBrowserClient();
      const files: Array<{ path: string; name: string; mime: string; size: number }> = [];
      for (const f of good) {
         const path = await uploadTwice({
            bucket: 'proof-requests',
            file: f,
            makePath: () => `${token}/shots/${crypto.randomUUID()}-${f.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80) || 'page'}`,
            contentType: f.type
         });
         if (!path) return false;
         files.push({ path, name: f.name.slice(0, 200), mime: f.type, size: f.size });
      }
      const { error } = await supabase.rpc('add_proof_files' as never, { p_token: token, p_files: files } as never);
      return !error;
   } catch {
      return false;
   }
}

/** The server's answer, or null when it can't be read. Pure. */
export function parseInfoNeeded(raw: unknown): InfoNeeded | null {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as Record<string, unknown>;
   const amount = r.amount == null ? Number.NaN : Number(r.amount);
   const token = typeof r.token === 'string' && r.token ? r.token : null;
   const locked = r.locked && typeof r.locked === 'object' ? (r.locked as { doc?: unknown; files?: unknown; tries_left?: unknown }) : null;
   const lockedLink = r.locked_link && typeof r.locked_link === 'object' ? (r.locked_link as { token?: unknown }) : null;
   const items = (Array.isArray(r.items) ? r.items : []).flatMap((item: unknown) => {
      const i = (item ?? {}) as { label?: unknown; hint?: unknown; kind?: unknown };
      return typeof i.label === 'string' && i.label.trim()
         ? [{ label: i.label.trim(), hint: typeof i.hint === 'string' && i.hint.trim() ? i.hint.trim() : null, ...(i.kind === 'question' ? { kind: 'question' as const } : {}) }]
         : [];
   });
   const income = parseIncomeAgain(r.income);
   return {
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      token,
      items: token ? items : [],
      locked:
         typeof locked?.doc === 'string' && locked.doc
            ? {
                 doc: locked.doc,
                 files: strings(locked.files),
                 triesLeft: typeof locked.tries_left === 'number' ? locked.tries_left : 5
              }
            : null,
      lockedLink: lockedLink ? parseLockedLink(lockedLink, typeof lockedLink.token === 'string' ? lockedLink.token : '') : null,
      ...(income ? { income } : {})
   };
}

function parseIncomeAgain(raw: unknown): IncomeAgain | null {
   if (!raw || typeof raw !== 'object') return null;
   const r = raw as { missing?: unknown; months?: unknown };
   const why = (['weak', 'months', 'fresh', 'unread'] as const).find((w) => w === r.missing) ?? 'none';
   return { why, days: 30 * Math.max(1, typeof r.months === 'number' ? Math.round(r.months) : 1) };
}

const dayWords = (ms: number) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
/** "Dec 2, 2026 – Dec 31, 2026": the first and the last day to send, Manila. Pure. */
export const incomeDays = (days: number, now = Date.now()): string => `${dayWords(now - (days - 1) * 86_400_000)} – ${dayWords(now)}`;

/** How many separate things we still need from them. Pure. */
export const infoNeededCount = (info: InfoNeeded | null | undefined): number =>
   info ? info.items.length + (info.locked ? 1 : 0) + (info.lockedLink ? 1 : 0) + (info.income ? 1 : 0) : 0;

/** One read: who is signed in (null = nobody), and what we need from them (null = it couldn't be read). */
export type InfoNeededRead = { user: string | null; info: InfoNeeded | null };

/** For the signed-in borrower. Never throws; undefined = we couldn't even tell who is signed in. */
export async function fetchInfoNeeded(): Promise<InfoNeededRead | undefined> {
   let user: string | null = null;
   try {
      const supabase = getSupabaseBrowserClient();
      const { data: auth } = await supabase.auth.getSession();
      user = auth.session?.user.id ?? null;
      if (!user) return { user: null, info: null };
      const { data, error } = await supabase.rpc('my_info_needed' as never);
      return { user, info: error ? null : parseInfoNeeded(data) };
   } catch {
      return user ? { user, info: null } : undefined;
   }
}

export type InfoNeededState = {
   /** undefined = still asking; null = signed out or couldn't tell. */
   info: InfoNeeded | null | undefined;
   user: string | null;
   /** The password just opened their PDF: the one on /documents, or one sent through a link. */
   pdfOpened: false | 'doc' | 'link';
};

/** What the screen shows after a read. A failed read keeps it (they may be typing), unless someone else signed in. Pure. */
export function afterRead(before: InfoNeededState, read: InfoNeededRead | undefined): InfoNeededState {
   if (!read) return { ...before, info: before.info ?? null };
   const same = read.user !== null && read.user === before.user;
   const info = read.info ?? (same ? (before.info ?? null) : null);
   return {
      info,
      user: read.user,
      pdfOpened:
         same && before.pdfOpened && !(before.pdfOpened === 'doc' ? read.info?.locked : read.info?.lockedLink) ? before.pdfOpened : false
   };
}

/** "BPI_Dec.pdf": the name of a file, not our words for a paper. Pure. */
const isFileName = (file: string): boolean => /\.[a-z0-9]{2,5}$/i.test(file);
/** "Your latest payslip" inside a sentence; a file name ("BPI_Dec.pdf") keeps its letters. Pure. */
const lowerFirst = (file: string): string => (isFileName(file) ? file : file.charAt(0).toLowerCase() + file.slice(1));
/** Reads right after "Password for …". "Where your pay arrives" or a question the team typed doesn't: "Password: …". Pure. */
const isThing = (file: string): boolean => isFileName(file) || /^(your|the|one|two|payslips|proof) /i.test(file);
/** A title that names the paper: our words and the paper apart, so the page translation can swap each (InfoNeeded). */
export type PaperTitle = { words: string; paper: string | null };
const paperTitle = (before: string, label: string, file: string): PaperTitle =>
   isThing(file) ? { words: before, paper: lowerFirst(file) } : { words: label, paper: file };

/** A paper from their work (our own labels): no GCash question about it. Pure. */
export const isWorkPaper = (file: string | null): boolean => !!file && !isFileName(file) && /payslip|employment|certificate/i.test(file);

export const INFO_NEEDED_COPY = {
   en: {
      title: (n: number) => (n === 1 ? 'We need 1 thing from you' : `We need ${n} things from you`),
      waiting: (amount: number | null) => (amount ? `Your $${amount} request waits until you send this.` : ''),
      send: 'Send',
      answer: 'Answer',
      // The file is in the title: two locked PDFs are two cards (George, 2026-12-24).
      locked: (file: string | null): PaperTitle =>
         file ? paperTitle('Help us open', 'Help us open:', file) : { words: 'Help us open your PDF', paper: null },
      lockedHint: 'It is locked. From GCash? Type your GCash number. If not, type the file’s password.',
      placeholder: 'GCash number or file password',
      // A payslip or a letter from work is never a GCash file.
      workHint: 'It is locked. Type the file’s password.',
      workPlaceholder: 'File password',
      open: 'Open my PDF',
      opening: 'Opening…',
      wrong: (left: number) =>
         left > 0 ? `That didn’t open it. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'That didn’t open it. Send screenshots instead.',
      failed: 'We couldn’t check it. Please try again.',
      opened: 'Opened. We’re reading it now.',
      privacy: 'Used once to open this file, never saved. Never your MPIN or login.',
      instead: 'Send screenshots instead',
      shots: 'Screenshots of your bank or wallet history',
      shotsHint: 'Your PDF didn’t open. Show your name, the dates and the amounts.',
      sendShots: 'Send screenshots',
      linkShots: (file: string | null): PaperTitle =>
         file ? paperTitle('Screenshots of', 'Screenshots:', file) : { words: 'Screenshots of your PDF', paper: null },
      linkShotsHint: 'Your PDF didn’t open. Open it on your phone and take a screenshot of every page.',
      sendingShots: 'Sending…',
      shotsFailed: 'That didn’t send. Use up to 10 photos, then try again.',
      income: CLEARER_PROOF,
      incomeWhy: {
         none: 'We need one for this amount.',
         weak: 'The one you sent doesn’t show your income clearly enough.',
         months: 'The one you sent shows too few days for this amount.',
         fresh: 'The one you sent is too old for this loan.',
         unread: 'We couldn’t read the one you sent. Sorry, that was on our side.'
      },
      incomeSend: 'Send your GCash, Maya or bank history for these days, every page. Payslips for the same days are fine too.'
   },
   // FIL: native check
   fil: {
      title: (n: number) => (n === 1 ? 'May 1 bagay kaming kailangan sa iyo' : `May ${n} bagay kaming kailangan sa iyo`),
      waiting: (amount: number | null) => (amount ? `Naghihintay ang $${amount} request mo hanggang ma-send mo ito.` : ''),
      send: 'I-send',
      answer: 'Sagutin',
      locked: (file: string | null): PaperTitle =>
         file ? { words: 'Tulungan kaming buksan:', paper: file } : { words: 'Tulungan kaming buksan ang PDF mo', paper: null },
      lockedHint: 'Naka-lock ito. Galing sa GCash? I-type ang GCash number mo. Kung hindi, ang password ng file.',
      placeholder: 'GCash number o password ng file',
      workHint: 'Naka-lock ito. I-type ang password ng file.',
      workPlaceholder: 'Password ng file',
      open: 'Buksan ang PDF ko',
      opening: 'Binubuksan…',
      wrong: (left: number) =>
         left > 0 ? `Hindi nabuksan. ${left} na subok pa.` : 'Hindi nabuksan. Screenshots na lang ang i-send.',
      failed: 'Hindi namin ma-check. Subukan ulit.',
      opened: 'Nabuksan na. Binabasa na namin.',
      privacy: 'Isang beses lang gagamitin para buksan ang file, hindi sine-save. Hindi kailanman ang MPIN o login mo.',
      instead: 'Screenshots na lang ang i-send',
      shots: 'Screenshots ng bank o wallet history mo',
      shotsHint: 'Hindi nabuksan ang PDF mo. Ipakita ang pangalan mo, mga petsa at halaga.',
      sendShots: 'I-send ang screenshots',
      linkShots: (file: string | null): PaperTitle =>
         file ? { words: 'Screenshots:', paper: file } : { words: 'Screenshots ng PDF mo', paper: null },
      linkShotsHint: 'Hindi nabuksan ang PDF mo. Buksan ito sa phone mo at i-screenshot ang bawat page.',
      sendingShots: 'Sine-send…',
      shotsFailed: 'Hindi na-send. Hanggang 10 photos lang, tapos subukan ulit.',
      income: 'Mas malinaw na proof of income',
      incomeWhy: {
         none: 'Kailangan namin ito para sa amount na ito.',
         weak: 'Hindi masyadong malinaw ang kita mo sa sinend mo.',
         months: 'Kulang ang mga araw sa sinend mo para sa amount na ito.',
         fresh: 'Masyado nang luma ang sinend mo para sa loan na ito.',
         unread: 'Hindi namin nabasa ang sinend mo. Pasensya na, sa amin ang problema.'
      },
      incomeSend: 'I-send ang GCash, Maya o bank history mo para sa mga araw na ito, lahat ng page. Okay din ang payslips sa parehong mga araw.'
   }
} as const;
export type InfoNeededLanguage = keyof typeof INFO_NEEDED_COPY;
