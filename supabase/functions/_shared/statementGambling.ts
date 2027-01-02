// Gambling in a pre-screening's e-wallet / bank history, as a hard red flag (George 2026-12-03).
//
// Before this, the pre-screening grade never looked at the history line by line: a password-locked GCash PDF
// reached Gemini only as totals (lockedPdfFacts), and for screenshots "gambling" ended up at most as prose in
// the summary, which the AI red-flag check then missed (two applicants with gambling in their summary were
// auto-✅'d, one got a loan). Now every line is checked:
//   - PDFs: their text layer (opened with the password when it was locked), every line, in code: no AI;
//   - images: a separate Gemini read that only copies the history's lines and marks the betting ones;
//   - scanned PDFs (photos of pages, no text): their page photos, read like images (2026-12-14: before this a
//     scan counted as a checked PDF with nothing found);
//   - PDFs with a broken text layer (clear to the eye, the letters have no name): the pages themselves, read like images.
// Every line goes through the team's merchant list (telegram_bot_settings.gambling_merchants, matchGambling);
// a line the AI marks as betting counts too (new sites aren't on the list yet).
import { toBase64 } from './base64.ts';
import { amountOnLine, type BetSize, betWords, cameIn, dayIn, isSmallBetting, sizeOfLines } from './betSize.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { waitsForClaude } from './claudeLine.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { notePicturePdfs, BROKEN_TEXT_NOTE, brokenPdfText, pdfJpegs, pdfText, PICTURE_PDF_PAGES } from './incomeDocs.ts';
import { GAMBLING_GENERIC, GAMBLING_SEED, matchGambling } from './intakeInterviewSignals.ts';
import { withToday } from './aiToday.ts';
import { type BackupBits, backupFlag, backupOnly, historyAfterBackup, withoutBackupRead } from './gamblingBackup.ts';
import { latePapersFlag } from './latePapers.ts';
import { leftOutFlag } from './leftOutPhotos.ts';
import { onePagePdfs } from './lockedPdfs.ts';
import { PICTURE_PDF_MAX, picturePdfPages } from './picturePdf.ts';
import type { PhotoMark } from './photoGambling.ts';

export type GamblingFile = { name: string; mime: string; bytes: Uint8Array };
/**
 * One betting line: the name it matched, the line as printed (account numbers cut), and who found it. `ai_only`: no
 * name on the team's list is printed on it, only the AI calls it betting.
 */
export type GamblingHit = { name: string; line: string; from: 'pdf_text' | 'ai_read'; ai_only?: true; amount?: number | null; dir?: string | null; when?: string | null; page?: number };
export type StatementGambling = {
   /** Betting lines found. */
   count: number;
   /** Names, most lines first. */
   names: Array<{ name: string; count: number }>;
   /** Up to 8 example lines for the team. */
   lines: string[];
   /** What was looked at: PDFs read by their text, images read by the AI, lines checked, files we couldn't open. */
   checked: { pdfs: number; images: number; lines: number; skipped: number; unread_scans?: number };
   /** The image read failed (the PDFs are still checked): the team is told it wasn't fully checked. */
   error?: string | null;
   /** With `error`: the names of the images (or scan pages, "file.pdf p3") that were not read. */
   unread?: string[];
   /** The names in `names` that only the AI calls betting (no listed name printed on any of their lines). */
   ai_names?: string[];
   /** How much was bet on the listed names' lines (betSize.ts). Absent on a grade from before 2026-12-22. */
   bet?: BetSize;
   /** The same without the general words ("casino"), when both are there: what we are sure of. */
   sure?: BetSize;
   /** Images read without one line on them: not a history, or a read that saw nothing. */
   blank?: string[];
   /** Some images wait for Claude's batch (claudeLine.ts): not checked and not failed. Never saved on a grade. */
   waits?: true;
   /** Every betting line, only when it was asked for (`keepHits`): never saved on a grade. */
   hits?: GamblingHit[];
};

const LINE_MAX = 160;
/** Long digit runs (account / reference numbers) cut from what we keep. Pure. */
export const cleanLine = (s: string) =>
   s
      .replace(/\d{7,}/g, '#')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LINE_MAX);

const squash = (s: string) =>
   s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');

/**
 * The betting name a line matches, or null. Like matchGambling, but a generic word ("casino", "slot") that is
 * part of the borrower's own name doesn't count: "TALA ROSE CASINO" is a surname (Casiño), not a casino. Pure.
 */
export const gamblingName = (line: string, merchants: readonly string[], ownNames: readonly string[] = []): string | null => {
   const name = matchGambling(line, merchants);
   if (!name) return null;
   const key = squash(name);
   if (GAMBLING_GENERIC.includes(key) || GAMBLING_GENERIC.includes(name.toLowerCase())) {
      const own = ownNames.flatMap((n) => n.split(/\s+/)).map(squash);
      if (own.includes(key)) return null;
   }
   return name;
};

/** Every betting line in these lines (deterministic). Pure. */
export const gamblingInLines = (lines: readonly string[], merchants: readonly string[], ownNames: readonly string[] = []): GamblingHit[] => {
   const hits: GamblingHit[] = [];
   for (const raw of lines) {
      const line = cleanLine(raw);
      if (!line) continue;
      const name = gamblingName(line, merchants, ownNames);
      if (name) hits.push({ name, line, from: 'pdf_text', amount: amountOnLine(line) });
   }
   return hits;
};

const CLOCK = /\b(\d{1,2}):(\d\d)\b/;
/** "9:10 PM" and "21:10" → "9:10". The same bet at 9:10 AM too is rare, and then it only counts once. Pure. */
export const clockIn = (text: string | null | undefined): string | null => {
   const m = CLOCK.exec(text ?? '');
   return m ? `${Number(m[1]) % 12}:${m[2]}` : null;
};
/** What tells two rows apart. Null = not printed, or not read. */
export type RowSigns = { day: string | null; clock: string | null; balance?: number | null; ref?: string | null; monthDay?: string | null; numbers?: string | null };
const MONTH_DAY = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})\b|\b(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
const NUMBERS = /\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/;
/**
 * The day as printed, for dates we can't be sure of: "Dec 3" has no year, "12/03" can be two days. Two different ones
 * are still two days. `monthDay` is there for a full date too, so "Dec 3" and "Dec 3, 2026" are one day. Pure.
 */
export const daySigns = (text: string): Pick<RowSigns, 'day' | 'monthDay' | 'numbers'> => {
   const day = dayIn(text);
   if (day) return { day, monthDay: `${new Date(`${day}T00:00:00Z`).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toLowerCase()} ${Number(day.slice(8))}`, numbers: null };
   const m = MONTH_DAY.exec(text);
   const n = NUMBERS.exec(text);
   return { day: null, monthDay: m ? `${(m[1] ?? m[4]).toLowerCase()} ${Number(m[2] ?? m[3])}` : null, numbers: n ? `${Number(n[1])}/${Number(n[2])}` : null };
};
const apart = <T>(a: T | null | undefined, b: T | null | undefined): boolean => a != null && b != null && a !== b;
/**
 * Betting rows of several screenshots → each row once. Screenshots overlap, each is read on its own, and two reads word
 * the same row differently or miss its date. So a row on another screenshot with the same name and amount is the same
 * row, unless its day, its time, or both its balance and its reference number say otherwise. Rows on one screenshot are
 * always different rows, and a row without an amount adds no money, so it stays. Never too many: people are turned
 * down on the sum. Pure.
 */
export const oncePerRow = <H extends GamblingHit>(hits: readonly H[], signs: (h: H) => RowSigns): H[] => {
   const kept: Array<{ hit: H; key: string; signs: RowSigns; pages: Set<number> }> = [];
   for (const page of [...new Set(hits.map((h) => h.page ?? 0))]) {
      for (const hit of hits.filter((h) => (h.page ?? 0) === page)) {
         const key = `${hit.name}|${hit.amount == null ? '' : Math.abs(hit.amount)}|${hit.dir === 'in' || (hit.dir !== 'out' && cameIn(hit.line))}`;
         const s = signs(hit);
         const same = kept.filter(
            (k) => hit.amount != null && k.key === key && !k.pages.has(page) && !apart(k.signs.day, s.day) && !apart(k.signs.clock, s.clock) && !apart(k.signs.monthDay, s.monthDay) && !apart(k.signs.numbers, s.numbers) && !(apart(k.signs.balance, s.balance) && apart(k.signs.ref, s.ref))
         );
         const twin = same.find((k) => k.signs.day === s.day && k.signs.clock === s.clock) ?? same[0];
         if (!twin) kept.push({ hit, key, signs: s, pages: new Set([page]) });
         else {
            twin.pages.add(page);
            twin.signs = { day: twin.signs.day ?? s.day, clock: twin.signs.clock ?? s.clock, balance: twin.signs.balance ?? s.balance, ref: twin.signs.ref ?? s.ref, monthDay: twin.signs.monthDay ?? s.monthDay, numbers: twin.signs.numbers ?? s.numbers };
         }
      }
   }
   return kept.map((k) => k.hit);
};

/** The hits → the grade's summary, or null when there are none. Pure. */
export const summarizeGambling = (hits: readonly GamblingHit[], checked: StatementGambling['checked'], error?: string | null): StatementGambling => {
   const by = new Map<string, number>();
   for (const h of hits) by.set(h.name, (by.get(h.name) ?? 0) + 1);
   const names = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
   const printed = new Set(hits.filter((h) => !h.ai_only).map((h) => h.name));
   const aiNames = names.map((n) => n.name).filter((n) => !printed.has(n));
   const listed = hits.filter((h) => !h.ai_only);
   const sure = listed.filter((h) => !GAMBLING_GENERIC.includes(h.name.trim().toLowerCase()));
   return {
      count: hits.length,
      names,
      lines: hits.slice(0, 8).map((h) => h.line),
      checked,
      ...(error ? { error } : {}),
      ...(aiNames.length ? { ai_names: aiNames } : {}),
      ...(listed.length ? { bet: sizeOfLines(listed) } : {}),
      ...(sure.length && sure.length < listed.length ? { sure: sizeOfLines(sure) } : {})
   };
};

/** Goes after the amount when only a part of the screenshots was read. Lines saved before 2026-12-27 don't have it. */
export const CAN_BE_MORE = '. Not every screenshot was read, so it can be more';
/**
 * "🎰 Gambling in their statement: GameZone ×26, BingoPlus ×3 (31 lines)" or null. Under ₱1,000 in all, or an amount
 * nobody could read, says so instead: that is a warning, not a turn-down (betSize.ts). Pure.
 */
export const gamblingRedFlag = (g: StatementGambling | null | undefined): string | null => {
   if (!g?.count) return null;
   const names = g.names
      .slice(0, 4)
      .map((n) => (n.count > 1 ? `${n.name} ×${n.count}` : n.name))
      .join(', ');
   const lines = `${g.count} line${g.count === 1 ? '' : 's'}`;
   // Found on a part of it: the amount is not all there is (2026-12-27).
   const part = g.error ? CAN_BE_MORE : '';
   if (g.bet && isSmallBetting(g.bet)) return `🎰 ${g.bet.php > 0 ? 'Small betting' : 'Betting'} in their statement: ${names} (${lines}, ${betWords(g.bet)})${part}`;
   return `🎰 Gambling in their statement: ${names} (${lines}${g.bet ? `, ${betWords(g.bet)}` : ''})${part}`;
};

/** For the card when nothing was found but something couldn't be checked. Pure. */
export const gamblingNotCheckedLine = (g: StatementGambling | null | undefined): string | null => {
   if (!g || g.count) return null;
   if (g.error) return '🎰 Gambling check couldn’t read every screenshot: look at the history yourself';
   if (g.checked.unread_scans) return '🎰 A scanned PDF couldn’t be fully checked for gambling: look at it yourself';
   if (g.checked.skipped) return '🎰 A locked PDF couldn’t be checked for gambling';
   return null;
};

/**
 * The names in a pre-screening's gambling find that are on the team's list. A line only the AI called betting
 * (a site not on the list), the free-time answers and a history that couldn't be checked are NOT here: those stay
 * flags for the team, never an automatic reject. Pure.
 */
export const listedGamblingNames = (g: StatementGambling | null | undefined, merchants: readonly string[]): string[] =>
   !g?.count ? [] : (g.names ?? []).filter((n) => n?.name && matchGambling(n.name, merchants)).map((n) => n.name);
/** With the goal check on, a score never reads "good" next to gambling they are turned down for (as for lying down). */
export const GAMBLING_CAP = 49;

/**
 * Every gambling line of a grade, for its flags and for what stops the automatic ✅: the history, what the backup reader
 * saw on photos Gemini could not read (gamblingBackup.ts), papers sent later, photos left out. When Gemini could not
 * read something there is always a line, whoever read it after. Pure.
 */
export const gamblingLines = (g: (BackupBits & { gambling?: StatementGambling | null }) | null | undefined) => {
   const b = g?.gambling_backup;
   const history = historyAfterBackup(g?.gambling, b);
   return {
      history: gamblingRedFlag(history) ?? gamblingNotCheckedLine(history),
      backup: backupFlag(g),
      late: latePapersFlag(withoutBackupRead(g?.late_papers, b)),
      leftOut: leftOutFlag(withoutBackupRead(g?.left_out_photos, b))
   };
};

/** The team's merchant list (telegram_bot_settings.gambling_merchants), else the seed. */
export async function loadGamblingMerchants(svc: SupabaseClient): Promise<readonly string[]> {
   try {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'gambling_merchants').maybeSingle();
      return gamblingMerchantsFrom((data as { value?: string | null } | null)?.value);
   } catch {
      return GAMBLING_SEED;
   }
}

/** The merchant list from the stored setting's value (a JSON list), else the seed. Never throws. Pure. */
export const gamblingMerchantsFrom = (value: string | null | undefined): readonly string[] => {
   try {
      const raw = JSON.parse(value ?? 'null');
      const list = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.trim().length >= 2).map((x) => x.trim()) : [];
      // The seed's newer names count even before the team list has them.
      return list.length ? [...new Set([...list, ...GAMBLING_SEED])] : GAMBLING_SEED;
   } catch {
      return GAMBLING_SEED;
   }
};

const IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const isPdf = (f: GamblingFile) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name);

/** A PDF's text lines (opened with its password when given); [] for a scanned PDF or one that won't open. */
export async function pdfLines(bytes: Uint8Array, password?: string | null): Promise<string[] | null> {
   try {
      const pages = await pdfText(new Uint8Array(bytes) as Uint8Array<ArrayBuffer>, password ?? undefined);
      return pages.flatMap((p) => p.split('\n')).filter((l) => l.trim());
   } catch {
      return null;
   }
}

/** Page photos of one scanned PDF read for gambling at most (each pair is one AI read). */
export const SCAN_PAGES_MAX = 40;
// All scan pages of one check together (page photos are a few hundred KB each).
const MAX_SCAN_BYTES = 16 * 1024 * 1024;
/** Real text, not the stray characters a scanner app leaves, and not a broken text layer: no name can be found in that. Pure. */
export const hasPdfText = (lines: readonly string[]) => lines.join('').replace(/\s+/g, '').length > 40 && !brokenPdfText(lines);
/** A scanned PDF's page photos as images; `more` = it has pages past the limit. Pure. */
export const scanPages = (f: GamblingFile, max = SCAN_PAGES_MAX): { pages: GamblingFile[]; more: boolean } => {
   const jpegs = pdfJpegs(f.bytes, max + 1);
   return { pages: jpegs.slice(0, max).map((bytes, i) => ({ name: `${f.name} p${i + 1}`, mime: 'image/jpeg', bytes })), more: jpegs.length > max };
};
/**
 * The pages of a PDF whose text layer is broken, each as a PDF of its own, as the amounts are read (incomeDocs). It has no
 * page photos to take out: its letters are drawings. None and `more` = too many pages, or it could not be taken apart.
 */
const drawnPages = async (f: GamblingFile, password: string | null, max = PICTURE_PDF_PAGES): Promise<{ pages: GamblingFile[]; more: boolean }> => {
   const count = (await pdfText(new Uint8Array(f.bytes) as Uint8Array<ArrayBuffer>, password ?? undefined)).length;
   // Screenshots in one long PDF: its first pages are looked at, and `more` says that it was not all of them.
   const most = picturePdfPages(f.bytes) ? Math.min(count, max) : count;
   const pages = most > max ? null : await onePagePdfs(f.bytes, password ?? undefined, most);
   return { pages: (pages ?? []).map((bytes, i) => ({ name: `${f.name} p${i + 1}`, mime: 'application/pdf', bytes })), more: !pages || most < count };
};

export const LINES_PROMPT = `You get screenshots or photos of a Philippine or Indonesian e-wallet or bank history (GCash, Maya, GoTyme, SeaBank, a bank app) a loan applicant sent us. Take your time and look at every screenshot fully, top to bottom.
Copy EVERY transaction line you can see, in order, into "lines": "text" = the description exactly as printed (the merchant, app or person, e.g. "Payment to Gamezone OLWP", "Received GCash from Gamemaster Integrated Inc", "Cash In via BingoPlus"), without dates, amounts or reference numbers. Keep it short: one entry per line, nothing else.
Set "betting": true on a line that is money to or from online gambling or gaming: a casino, betting, e-sabong, bingo, lotto, slots, color game or e-games site or app, or the company behind one (e.g. BingoPlus, ArenaPlus, Casino Plus, OKBet, GameZone / Gamemaster, Playmate Leisure, ArionPlay, Solaire Online, Okada Online, PeryaGame, Lucky Cola, JILI, PHLWin, Bet88, 747Live, DigiPlus), and put that site's name in "name". Winnings paid out by such a site count too. On a betting line only, also give "amount": the pesos printed for that line as a plain number (null when you can't read it, never the balance), "dir": "out" when the money went to the site, "in" when it came back from it, and "when": the date and time printed for it, or null.
Never mark as betting: shops, food, load, bills, banks and e-wallet transfers, payment gateways on their own (Starpay, PayMongo, ECPay, Bancnet), people's names, or mobile game top-ups unless they are casino or betting games.
Not a transaction history (a payslip, an ID, a chat): "lines": [].
Reply with only json: {"lines":[{"text":"...","betting":false,"name":null},{"text":"...","betting":true,"name":"...","amount":50.00,"dir":"out","when":"..."}]}`;

/** `page` = which read it came from (one screenshot each). */
type AiLine = { text: string; amount: number | null; dir: string | null; betting: boolean; name: string | null; when?: string | null; page?: number };

/** 1200, "1,200.00" or "₱-50.00" → a number; anything else is not read. Pure. */
export const toPesos = (v: unknown): number | null => {
   if (typeof v === 'number') return Number.isFinite(v) ? v : null;
   if (typeof v !== 'string') return null;
   const m = /^\s*[-+]?\s*(?:₱|PHP|P)?\s*[-+]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s*(?:PHP)?\s*$/i.exec(v);
   return m ? Number(`${m[1].replace(/,/g, '')}${m[2] ?? ''}`) : null;
};

/** The AI's reply → clean lines. Pure. */
export const toAiLines = (raw: unknown): AiLine[] => {
   const list = Array.isArray((raw as { lines?: unknown } | null)?.lines) ? (raw as { lines: unknown[] }).lines : [];
   return list
      .map((x) => {
         const o = (x ?? {}) as Record<string, unknown>;
         const text = typeof o.text === 'string' ? o.text.trim() : '';
         return {
            text,
            amount: toPesos(o.amount),
            dir: typeof o.dir === 'string' ? o.dir : null,
            betting: o.betting === true,
            name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : null,
            ...(typeof o.when === 'string' && o.when.trim() ? { when: o.when.trim().slice(0, 40) } : {})
         };
      })
      .filter((l) => l.text)
      .slice(0, 600);
};

/**
 * Lines out of a reply that isn't valid JSON (cut off at the token limit, a missing comma): every complete
 * {"text": …} object in it. 2026-12-03 bench: 2 of 20 replies broke this way and lost a whole history. Pure.
 */
export const salvageLines = (text: string): AiLine[] => {
   const out: AiLine[] = [];
   for (const m of text.matchAll(/\{[^{}]*?"text"\s*:\s*"((?:[^"\\]|\\.)*)"[^{}]*\}/g)) {
      const obj = m[0];
      let parsed: unknown = null;
      try {
         parsed = JSON.parse(obj);
      } catch {
         const name = obj.match(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? null;
         parsed = { text: m[1], betting: /"betting"\s*:\s*true/.test(obj), name };
      }
      out.push(...toAiLines({ lines: [parsed] }));
   }
   return out;
};

/** The AI's lines → hits: the merchant list first, then the lines only the AI calls betting. Pure. */
export const aiLineHits = (lines: readonly AiLine[], merchants: readonly string[], ownNames: readonly string[] = []): GamblingHit[] =>
   lines
      .map((l): GamblingHit | null => {
         const line = cleanLine(l.text);
         const listed = gamblingName(line, merchants, ownNames);
         const said = { ...(l.amount != null ? { amount: l.amount } : {}), ...(l.dir ? { dir: l.dir } : {}), ...(l.when ? { when: l.when } : {}), ...(l.page != null ? { page: l.page } : {}) };
         if (listed) return { name: listed, line, from: 'ai_read', ...said };
         // The AI says betting but no listed name: count it only with a site name that isn't the borrower.
         if (l.betting && l.name && !ownNames.some((n) => squash(n) && squash(l.name as string).includes(squash(n)))) {
            return { name: l.name, line, from: 'ai_read', ai_only: true, ...said };
         }
         return null;
      })
      .filter((h): h is GamblingHit => !!h);

/**
 * One Gemini read of a few history screenshots: every line, betting ones marked. Throws when nothing usable came back
 * (an empty reply too: the model answers {"lines": []} for a page that is not a history, so silence is not "clean").
 * `feature`: the name it is counted under in ai_usage. `cut` = the reply stopped before its end, so rows are missing.
 *
 * Low thinking, like every other reader of these screens. With "medium" one phone screenshot of a GCash PDF (70 small
 * rows) got no answer in 45 s, twice: a month of betting was then "not checked" (2026-12-25).
 */
export async function readHistoryLines(
   key: string,
   images: readonly GamblingFile[],
   timeoutMs = 80_000,
   feature = 'prescreen_gambling',
   /** Claude may answer it when it is the paper reader (claudeLine.ts): only the grade of a sign-up says so. */
   line = false
): Promise<{ lines: AiLine[]; cut: boolean }> {
   const parts: unknown[] = [{ text: `${images.length} screenshot(s) of their history:` }];
   images.forEach((f, i) => {
      // A page of a PDF with a broken text layer (drawnPages): without the note one such page never came back (2026-12-29, 4 of 4).
      parts.push({ text: `Screenshot ${i + 1}:${isPdf(f) ? ` ${BROKEN_TEXT_NOTE}` : ''}` });
      parts.push({ inlineData: { mimeType: f.mime || 'image/jpeg', data: toBase64(f.bytes) } });
   });
   const res = await geminiFetch(key, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
         systemInstruction: { parts: [{ text: withToday(LINES_PROMPT) }] },
         contents: [{ role: 'user', parts }],
         generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 32000, thinkingConfig: { thinkingLevel: 'low' } }
      })
   }, undefined, undefined, line ? feature : undefined);
   if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
   const json = (await res.json()) as { candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
   logAiUsage(feature, GEMINI_MODEL, geminiTokens(json));
   const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('');
   if (!text.trim()) throw new Error('gemini: empty reply');
   const cut = json.candidates?.[0]?.finishReason === 'MAX_TOKENS';
   try {
      return { lines: toAiLines(JSON.parse(text)), cut };
   } catch (err) {
      const salvaged = salvageLines(text);
      if (salvaged.length) return { lines: salvaged, cut };
      throw err;
   }
}

/** One screenshot per AI read: a phone screenshot of a PDF holds 70 rows, and two of those never came back in time. */
export const IMAGES_PER_READ = 1;
/** A long scan goes two pages at a time, so one check starts with 20 reads at most. */
export const MANY_IMAGES = 12;
/** Groups of screenshots, in order. Pure. */
export const chunk = <T>(list: readonly T[], size: number): T[][] => {
   const out: T[][] = [];
   for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
   return out;
};

type GroupRead = { lines: AiLine[]; unread: string[]; blank: string[]; error: string | null; waits?: boolean };
/**
 * Each group read once, and once more when that fails or is slow, now one screenshot at a time. A slow read is not
 * stopped for it: a full screenshot takes 30 to 50 s, so a second try alone, with less time than the first, could hardly
 * end (2026-12-25: 2 of 6). The first full answer counts. `timeoutMs` = when the second one starts; all of it ends at
 * 1.6 times that. Lines from everything that worked are kept, also those of a reply that was cut off.
 */
async function readAllImages(key: string, images: readonly GamblingFile[], timeoutMs: number, feature?: string, line = false) {
   const total = Math.round(timeoutMs * 1.6);
   let reads = 0;
   const once = async (group: readonly GamblingFile[], ms: number): Promise<GroupRead> => {
      const r = await readHistoryLines(key, group, ms, feature, line);
      const page = reads++;
      const names = group.map((f) => f.name);
      return {
         lines: r.lines.map((l) => ({ ...l, page })),
         unread: r.cut ? names : [],
         blank: !r.cut && !r.lines.length ? names : [],
         error: r.cut ? 'gemini: the reply was cut off' : null
      };
   };
   const join = (parts: readonly GroupRead[]): GroupRead => ({
      lines: parts.flatMap((p) => p.lines),
      unread: parts.flatMap((p) => p.unread),
      blank: parts.flatMap((p) => p.blank),
      error: parts.reduce<string | null>((e, p) => p.error ?? e, null),
      waits: parts.some((p) => p.waits)
   });
   const readGroup = async (group: readonly GamblingFile[]): Promise<GroupRead> => {
      const began = Date.now();
      const first = once(group, total);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const slow = new Promise<'slow'>((r) => (timer = setTimeout(() => r('slow'), timeoutMs)));
      const notRead = (files: readonly GamblingFile[], err: unknown): GroupRead => {
         const why = err instanceof Error ? err.message : String(err);
         return { lines: [], unread: files.map((f) => f.name), blank: [], error: why.slice(0, 160), ...(line && waitsForClaude(why) ? { waits: true } : {}) };
      };
      // Waiting for Claude's batch is an answer: a second ask gives the same one.
      const early = await Promise.race([first.catch((err) => (notRead(group, err).waits ? notRead(group, err) : ('failed' as const))), slow]);
      clearTimeout(timer);
      if (typeof early !== 'string') return early;
      const left = Math.max(total - (Date.now() - began), Math.round(timeoutMs * 0.6));
      const again = Promise.all(
         group.map((f) =>
            once([f], left).catch((err) => notRead([f], err))
         )
      ).then(join);
      if (early === 'failed') return again;
      // Cut off or without one line is not a full answer: it only counts when the other one is no better.
      const full = (p: Promise<GroupRead>) => p.then((r) => (r.unread.length || r.blank.length ? Promise.reject(new Error('not all of it')) : r));
      return Promise.any([full(first), full(again)]).catch(async () => {
         const [a, b] = [await first.catch(() => null), await again];
         return a && (a.unread.length - b.unread.length || b.lines.length - a.lines.length) < 0 ? a : b;
      });
   };
   // The pages of a PDF with a broken text layer always one by one: in a pair, a page nothing was read on would not show.
   const groups = [...chunk(images.filter((f) => !isPdf(f)), images.length > MANY_IMAGES ? 2 : IMAGES_PER_READ), ...chunk(images.filter(isPdf), 1)];
   const all = join(await Promise.all(groups.map(readGroup)));
   return { lines: all.lines, read: images.length - all.unread.length, error: all.error, failedImages: all.unread.length, unread: all.unread, blank: all.blank, waits: all.waits === true };
}

// Inline request limit is 20 MB; base64 grows files by a third.
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

/**
 * Checks every proof-of-income / history file for gambling. PDFs by their text (passwords: what opened a
 * locked one, by file name); images by one Gemini read. Never throws: a failed image read is kept as `error`.
 */
export async function scanForGambling(opts: {
   files: readonly GamblingFile[];
   passwords?: Record<string, string> | null;
   geminiKey: string | null;
   merchants: readonly string[];
   ownNames?: readonly string[];
   /** Longest one AI read may take (the grade runs next to it; the function has a time limit). */
   timeoutMs?: number;
   /** Counted under this name in ai_usage ('prescreen_gambling' when not given). */
   feature?: string;
   keepHits?: boolean;
   /** Claude may read the images (claudeLine.ts): only the grade of a sign-up says so. Then `waits` can come back. */
   line?: boolean;
}): Promise<StatementGambling | null> {
   const own = (opts.ownNames ?? []).filter(Boolean);
   const hits: GamblingHit[] = [];
   const checked: StatementGambling['checked'] = { pdfs: 0, images: 0, lines: 0, skipped: 0 };
   const scanImages: GamblingFile[] = [];
   /** The page names of each PDF with a broken text layer. */
   const drawn: string[][] = [];
   let unreadScans = 0;
   await notePicturePdfs(opts.files.filter(isPdf));
   for (const f of opts.files.filter(isPdf)) {
      const password = opts.passwords?.[f.name] ?? null;
      const lines = await pdfLines(f.bytes, password);
      if (!lines) {
         checked.skipped += 1;
         continue;
      }
      if (!hasPdfText(lines)) {
         // A scan: no text to search. Its page photos are read by the AI with the screenshots; a scan whose
         // pages can't be taken out, or that is longer than the limit, is said to be not fully checked.
         let scan = brokenPdfText(lines) ? await drawnPages(f, password) : scanPages(f);
         // Screenshots made into a PDF: their pictures can't be taken out as they are, so each page is looked at (picturePdf.ts).
         const pictures = picturePdfPages(f.bytes);
         if (pictures > scan.pages.length) scan = await drawnPages(f, password, PICTURE_PDF_MAX);
         if (!scan.pages.length || scan.more) unreadScans += 1;
         if (scan.pages.length) checked.pdfs += 1;
         if (scan.pages.some(isPdf)) drawn.push(scan.pages.map((p) => p.name));
         scanImages.push(...scan.pages);
         continue;
      }
      checked.pdfs += 1;
      checked.lines += lines.length;
      hits.push(...gamblingInLines(lines, opts.merchants, own));
   }
   let error: string | null = null;
   let unread: string[] = [];
   let blank: string[] = [];
   let waits = false;
   const images: GamblingFile[] = [];
   let size = 0;
   for (const f of opts.files.filter((x) => !isPdf(x) && IMAGE_TYPES.has((x.mime || '').toLowerCase()))) {
      if (size + f.bytes.length > MAX_IMAGE_BYTES) {
         checked.skipped += 1;
         continue;
      }
      size += f.bytes.length;
      images.push(f);
   }
   let scanSize = 0;
   let scanOver = false;
   for (const f of scanImages) {
      if (scanSize + f.bytes.length > MAX_SCAN_BYTES) {
         scanOver = true;
         continue;
      }
      scanSize += f.bytes.length;
      images.push(f);
   }
   if (scanOver) unreadScans += 1;
   if (images.length) {
      if (!opts.geminiKey) error = 'no Gemini key';
      else {
         const r = await readAllImages(opts.geminiKey, images, opts.timeoutMs ?? 80_000, opts.feature, opts.line === true);
         checked.images = r.read;
         checked.lines += r.lines.length;
         hits.push(...oncePerRow(aiLineHits(r.lines, opts.merchants, own), (h) => ({ ...daySigns(`${h.when ?? ''} ${h.line}`), clock: clockIn(h.when) ?? clockIn(h.line) })));
         // Some screenshots weren't read: say so (the team looks), unless gambling was found anyway.
         if (r.failedImages) error = `${r.failedImages} of ${images.length} screenshot(s) not read: ${r.error ?? 'failed'}`;
         unread = r.unread;
         blank = r.blank;
         waits = r.waits;
         // Rows on some pages of such a PDF and none on another: nobody can say that page was read. None on all of them is
         // no history (a payslip), as on a photo.
         for (const pages of drawn) if (blank.some((n) => pages.includes(n)) && !pages.every((n) => blank.includes(n))) unreadScans += 1;
      }
   }
   if (unreadScans) checked.unread_scans = unreadScans;
   if (!checked.pdfs && !checked.images && !checked.skipped && !checked.unread_scans && !error) return null;
   return { ...summarizeGambling(hits, checked, error), ...(unread.length ? { unread } : {}), ...(blank.length ? { blank } : {}), ...(waits ? { waits: true as const } : {}), ...(opts.keepHits ? { hits } : {}) };
}

/**
 * The listed gambling names in a scanned PDF (photos of pages, no text), from an AI read of every page photo.
 * Null = not a scan (it has text, also a broken text layer, or it won't open). `unread` = some pages could not be read.
 * Never throws.
 */
export async function scannedPdfNames(opts: {
   bytes: Uint8Array;
   geminiKey: string | null;
   merchants: readonly string[];
   ownNames?: readonly string[];
   timeoutMs?: number;
}): Promise<{ names: string[]; ai: string[]; pages: number; unread: boolean } | null> {
   // Two pages are enough to tell a scan from an export, and cheap on a long file.
   const head = await pdfText(new Uint8Array(opts.bytes) as Uint8Array<ArrayBuffer>, undefined, 2).catch(() => null);
   if (!head || hasPdfText(head) || brokenPdfText(head)) return null;
   const scan = scanPages({ name: 'scan.pdf', mime: 'application/pdf', bytes: opts.bytes });
   const pages: GamblingFile[] = [];
   let size = 0;
   let over = scan.more;
   for (const p of scan.pages) {
      if (size + p.bytes.length > MAX_SCAN_BYTES) {
         over = true;
         continue;
      }
      size += p.bytes.length;
      pages.push(p);
   }
   if (!pages.length || !opts.geminiKey) return { names: [], ai: [], pages: 0, unread: true };
   const own = (opts.ownNames ?? []).filter(Boolean);
   const r = await readAllImages(opts.geminiKey, pages, opts.timeoutMs ?? 50_000).catch(() => null);
   if (!r) return { names: [], ai: [], pages: 0, unread: true };
   // Listed names only: a line only the AI calls betting stays with the team (the statement step's rule).
   const names = [...new Set(r.lines.map((l) => gamblingName(cleanLine(l.text), opts.merchants, own)).filter((n): n is string => !!n))];
   const ai = [...new Set(aiLineHits(r.lines, opts.merchants, own).filter((h) => h.ai_only).map((h) => h.name))].filter((n) => !names.includes(n));
   return { names, ai, pages: r.read, unread: over || r.failedImages > 0 };
}

/**
 * Longest one photo read may take outside pre-screening. With the one retry (60% of it) a check ends within 72 s:
 * the borrower's app waits 90 s for a statement read, and a proof of income has its own time limit.
 */
export const PHOTO_CHECK_TIMEOUT_MS = 45_000;
export type PhotoCheck = {
   /** Photo files looked at: images and scanned PDFs. */
   files: number;
   /** Every one of them was read line by line. */
   ok: boolean;
   /** Lines the AI copied from them. */
   lines: number;
   /** Names on the team's list that are printed on them, most lines first. */
   listed: Array<{ name: string; count: number }>;
   /** Names only the AI calls betting: a flag for the team, never an automatic reject. */
   ai: string[];
   /** How much was bet on the listed names' lines (betSize.ts). */
   bet?: BetSize;
   /** Every betting line, only when it was asked for (`keepHits`). */
   hits?: GamblingHit[];
   /** Why it was not fully read, for the log. */
   error: string | null;
   /**
    * The photos Gemini gave nothing on, for the backup reader (gamblingBackupRead.photoBackup). names null = all of
    * them; only = nothing else was left out (a file too big, pages past the limit).
    */
   unread?: { names: string[] | null; only: boolean };
   /**
    * What the backup reader saw on those. Its own place on purpose: `listed` turns people down by itself, and a find by
    * this reader never may. `ok` above stays false whatever it read.
    */
   backup?: { ok: boolean; names: string[] };
};

/**
 * scanForGambling on the PHOTOS among these files: images and scanned PDFs. A PDF with text is left out (its rows are
 * read and matched in code already). Null = there are no photos. Never throws: anything that goes wrong is ok: false,
 * so the team is told the photos were not checked.
 */
export async function checkPhotosForGambling(opts: {
   files: readonly GamblingFile[];
   passwords?: Record<string, string> | null;
   geminiKey: string | null;
   merchants: readonly string[];
   ownNames?: ReadonlyArray<string | null | undefined>;
   timeoutMs?: number;
   feature: string;
   keepHits?: boolean;
}): Promise<PhotoCheck | null> {
   const photos: GamblingFile[] = [];
   for (const f of opts.files) {
      if (!isPdf(f)) {
         if (/^image\//i.test(f.mime)) photos.push(f);
         continue;
      }
      // Two pages are enough to tell a scan from an export. One that won't open is said to be unreadable by the reader.
      const head = await pdfText(new Uint8Array(f.bytes) as Uint8Array<ArrayBuffer>, opts.passwords?.[f.name] ?? undefined, 2).catch(() => null);
      if (head && !hasPdfText(head)) photos.push(f);
   }
   if (!photos.length) return null;
   const failed = (error: string): PhotoCheck => ({ files: photos.length, ok: false, lines: 0, listed: [], ai: [], error });
   // A file type the scanner passes over (a GIF) is a photo nobody checked.
   const passedOver = photos.some((f) => !isPdf(f) && !IMAGE_TYPES.has(f.mime.toLowerCase()));
   try {
      const g = await scanForGambling({
         files: photos,
         passwords: opts.passwords,
         geminiKey: opts.geminiKey,
         merchants: opts.merchants,
         ownNames: (opts.ownNames ?? []).filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
         timeoutMs: opts.timeoutMs ?? PHOTO_CHECK_TIMEOUT_MS,
         feature: opts.feature,
         ...(opts.keepHits ? { keepHits: true } : {})
      });
      if (!g) return failed('file type the check cannot open');
      const ai = new Set(g.ai_names ?? []);
      const error = g.error ?? (g.checked.skipped ? 'a file was too big or locked' : g.checked.unread_scans ? 'not every page of a scan was read' : passedOver ? 'file type the check cannot open' : null);
      if (error) console.warn('photo gambling check: not complete', opts.feature, error);
      const unread = g.unread?.length ? g.unread : opts.geminiKey ? undefined : null;
      return {
         files: photos.length,
         ok: !error,
         lines: g.checked.lines,
         listed: g.names.filter((n) => !ai.has(n.name)),
         ai: [...ai],
         ...(g.bet ? { bet: g.bet } : {}),
         ...(g.hits ? { hits: g.hits } : {}),
         error,
         ...(unread !== undefined ? { unread: { names: unread, only: !g.checked.skipped && !g.checked.unread_scans && !passedOver } } : {})
      };
   } catch (err) {
      const why = err instanceof Error ? err.message.slice(0, 160) : 'failed';
      console.warn('photo gambling check failed', opts.feature, why);
      return { ...failed(why), unread: { names: null, only: !passedOver } };
   }
}

/**
 * The mark kept on a statement's file. `rows` = the rows the amount reader found on the same file: rows there but not
 * one line in the gambling read means that read saw nothing, so it is not counted as checked. A name the backup reader
 * saw goes with the ones "only the AI calls betting": the team looks, nothing else happens. It must never be in `names`
 * (statementRead puts those in bet_names, and statementCard.statementGamblingNames turns people down on them). Pure.
 */
export const photoMark = (c: PhotoCheck, rows: number): PhotoMark => {
   const names = c.listed.slice(0, 5).map((n) => n.name.slice(0, 40));
   const ai = [...backupOnly(c), ...c.ai].slice(0, 3).map((n) => n.slice(0, 40));
   return { ok: c.ok && !(rows > 0 && c.lines === 0), ...(names.length ? { names } : {}), ...(ai.length ? { ai } : {}) };
};

/**
 * A re-grade that couldn't open a locked PDF again (the password isn't kept) keeps what the earlier check found
 * in it, so a ✅ can't wash the flag away. Pure.
 */
export const keepEarlierGambling = (now: StatementGambling | null, before: StatementGambling | null | undefined): StatementGambling | null => {
   if (!before?.count) return now;
   if (!now) return before;
   if (now.checked.skipped && now.count < before.count) return before;
   return now;
};


// ---- Benchmark (George 2026-12-03: "use previous examples as a benchmark … try to find them again") ----------
// telegram_bot_settings.gambling_benchmark = [{"id": "<pre_screenings id>", "gambling": true | false}]: past
// applicants the team knows had (or didn't have) gambling in their history. {"gambling_bench": true} on
// kyc-cross-check re-checks each one's files with today's check and says which it found. Writes nothing.
export type BenchCase = { id: string; gambling: boolean };
export type BenchResult = { id: string; expected: boolean; found: number; names: string[]; checked: StatementGambling['checked'] | null; error: string | null; ok: boolean; /** How much was bet (betSize.ts). */ bet?: BetSize | null };

/** Score the bench: caught = expected gambling and found, false alarms = found on a clean one. Pure. */
export const benchScore = (rows: readonly BenchResult[]) => {
   const pos = rows.filter((r) => r.expected);
   const neg = rows.filter((r) => !r.expected);
   return {
      caught: `${pos.filter((r) => r.found > 0).length}/${pos.length}`,
      false_alarms: `${neg.filter((r) => r.found > 0).length}/${neg.length}`,
      missed: pos.filter((r) => !r.found).map((r) => r.id.slice(0, 8)),
      wrongly_flagged: neg.filter((r) => r.found).map((r) => r.id.slice(0, 8))
   };
};

export async function gamblingBench(svc: SupabaseClient, onlyIds?: string[] | null, onRow: (r: BenchResult) => void = () => {}) {
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'gambling_benchmark').maybeSingle();
   let cases: BenchCase[] = [];
   try {
      const raw = JSON.parse((setting as { value?: string | null } | null)?.value ?? '[]');
      cases = (Array.isArray(raw) ? raw : []).filter((c): c is BenchCase => typeof c?.id === 'string' && typeof c?.gambling === 'boolean');
   } catch {
      return { error: 'gambling_benchmark is not JSON' };
   }
   if (onlyIds?.length) cases = cases.filter((c) => onlyIds.includes(c.id));
   const [{ data: keyData }, merchants] = await Promise.all([svc.rpc('gemini_api_key'), loadGamblingMerchants(svc)]);
   const geminiKey = typeof keyData === 'string' && keyData.trim() ? keyData.trim() : null;
   const rows: BenchResult[] = [];
   // Told as each case ends: a run that is stopped half way keeps what it has.
   const told = (r: BenchResult): BenchResult => (onRow(r), r);
   // Two at a time: each image read takes a while, and the function has a time limit.
   for (let i = 0; i < cases.length; i += 2) {
      rows.push(
         ...(await Promise.all(
            cases.slice(i, i + 2).map(async (c): Promise<BenchResult> => {
               try {
                  const { data: row } = await svc.from('pre_screenings').select('name, income_files').eq('id', c.id).maybeSingle();
                  const list = ((row as { income_files?: Array<{ path: string; name?: string; mime?: string }> | null } | null)?.income_files ?? []).filter((f) => f?.path);
                  const files = (
                     await Promise.all(
                        list.map(async (f) => {
                           const d = await svc.storage.from('pre-screenings').download(f.path);
                           if (d.error || !d.data) return null;
                           return { name: f.name || f.path.split('/').pop() || 'file', mime: f.mime || d.data.type, bytes: new Uint8Array(await d.data.arrayBuffer()) };
                        })
                     )
                  ).filter((f) => !!f) as GamblingFile[];
                  const g = await scanForGambling({ files, geminiKey, merchants, ownNames: [(row as { name?: string } | null)?.name ?? ''] });
                  const found = g?.count ?? 0;
                  return told({
                     id: c.id,
                     expected: c.gambling,
                     found,
                     names: (g?.names ?? []).map((n) => `${n.name} ×${n.count}`),
                     checked: g?.checked ?? null,
                     error: g?.error ?? null,
                     ok: c.gambling === found > 0,
                     bet: g?.bet ?? null
                  });
               } catch (err) {
                  return told({ id: c.id, expected: c.gambling, found: 0, names: [], checked: null, error: err instanceof Error ? err.message : String(err), ok: false });
               }
            })
         ))
      );
   }
   return { score: benchScore(rows), rows };
}
